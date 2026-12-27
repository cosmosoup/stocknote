import { getSupabase, getMacroStrategy } from "./supabase";
import { toSessions } from "./records";
import { getChangeFixes } from "./corrections";
import { listWeeks, weekStats } from "./weekly";
import { complete } from "./llm";
import { resolveTier } from "./aiMode";
import type { AnnualReport, AnnualStats, MarketData } from "@/types";

/**
 * 年間総括。report_log（日次記録）と asset_snapshot から数値を算出し、Claudeが振り返りを書く。
 * 保存先は settings テーブルの `annual:YYYY`。
 */

const KEY = "annual:";

interface Row { date: string; daily_pct: number; total_jpy: number; md: Partial<MarketData>; sp500_chg: number }

async function fetchRows(year: number): Promise<Row[]> {
  const { data, error } = await getSupabase()
    .from("report_log")
    .select("report_date, daily_pct, total_jpy, market_data")
    .gte("report_date", `${year}-01-01`)
    .lte("report_date", `${year}-12-31`)
    .order("report_date");
  if (error) throw new Error(`年間データの取得に失敗: ${error.message}`);
  const fixes = await getChangeFixes();
  return (data as { report_date: string; daily_pct: number; total_jpy: number; market_data: MarketData | null }[]).map((r) => {
    const fix = fixes.get(r.report_date);
    const md: Partial<MarketData> = r.market_data ?? {};
    if (fix) {
      md.sp500_chg = fix.sp500_chg;
      md.portfolio = md.portfolio?.map((h) => ({ ...h, change_pct: fix.holdings[h.ticker] ?? h.change_pct }));
    }
    return { date: r.report_date, daily_pct: fix?.daily_pct ?? r.daily_pct ?? 0, total_jpy: r.total_jpy, md, sp500_chg: md.sp500_chg ?? 0 };
  });
}

const compound = (vals: number[]) => (vals.reduce((m, v) => m * (1 + v / 100), 1) - 1) * 100;
const std = (v: number[]) => {
  const m = v.reduce((s, x) => s + x, 0) / v.length;
  return Math.sqrt(v.reduce((s, x) => s + (x - m) ** 2, 0) / Math.max(1, v.length - 1));
};
const maxDrawdown = (curve: number[]) => {
  let peak = 1, dd = 0;
  for (const c of curve) {
    const m = 1 + c / 100;
    peak = Math.max(peak, m);
    dd = Math.min(dd, (m / peak - 1) * 100);
  }
  return dd;
};

export async function buildAnnualStats(year: number): Promise<AnnualStats> {
  const rows = await fetchRows(year);
  const sessions = toSessions(rows);
  if (sessions.length < 2) throw new Error(`${year}年の記録が不足しています`);

  const port = sessions.map((r) => r.daily_pct);
  const sp = sessions.map((r) => r.md.sp500_chg ?? 0);
  let pm = 1, sm = 1, peak = 1;
  const series = sessions.map((r, i) => {
    pm *= 1 + port[i] / 100;
    sm *= 1 + sp[i] / 100;
    peak = Math.max(peak, pm);
    return { date: r.date, port: (pm - 1) * 100, sp: (sm - 1) * 100, dd: (pm / peak - 1) * 100 };
  });

  const months = [...new Set(sessions.map((r) => r.date.slice(0, 7)))];
  const monthly = months.map((month) => {
    const idx = sessions.map((r, i) => (r.date.startsWith(month) ? i : -1)).filter((i) => i >= 0);
    const last = rows.filter((r) => r.date.startsWith(month)).pop()!;
    return {
      month,
      port: compound(idx.map((i) => port[i])),
      sp: compound(idx.map((i) => sp[i])),
      vix: last.md.vix ?? 0, tnx: last.md.tnx ?? 0, usdjpy: last.md.usdjpy ?? 0, oil: last.md.oil ?? 0, gold: last.md.gold ?? 0,
    };
  });

  // 銘柄別の寄与度（その日の構成比 × 前日比 の合計。概算）
  const contrib = new Map<string, { points: number; days: number }>();
  for (const r of sessions) {
    for (const h of r.md.portfolio ?? []) {
      const c = contrib.get(h.ticker) ?? { points: 0, days: 0 };
      c.points += ((h.weight ?? 0) / 100) * (h.change_pct ?? 0);
      c.days += 1;
      contrib.set(h.ticker, c);
    }
  }
  const contributions = [...contrib.entries()].map(([ticker, c]) => ({ ticker, ...c })).sort((a, b) => b.points - a.points);

  // 月末時点の構成比と、月ごとの銘柄の入れ替え
  const allocation = months.map((month) => {
    const md = rows.filter((r) => r.date.startsWith(month)).pop()!.md;
    const weights: Record<string, number> = {};
    for (const h of md.portfolio ?? []) weights[h.ticker] = (weights[h.ticker] ?? 0) + h.weight;
    return { month, weights, cash: Math.max(0, 100 - Object.values(weights).reduce((s, v) => s + v, 0)) };
  });
  const changes = allocation.slice(1).map((a, i) => {
    const prev = Object.keys(allocation[i].weights);
    const cur = Object.keys(a.weights);
    return { month: a.month, added: cur.filter((t) => !prev.includes(t)), removed: prev.filter((t) => !cur.includes(t)) };
  }).filter((c) => c.added.length || c.removed.length);

  const { data: snaps } = await getSupabase()
    .from("asset_snapshot")
    .select("snapshot_date, total_jpy, stocks_jpy, trust_jpy, btc_jpy, cash_jpy, free_cash_jpy")
    .gte("snapshot_date", `${year}-01-01`)
    .lte("snapshot_date", `${year}-12-31`)
    .order("snapshot_date");
  const assets = ((snaps ?? []) as { snapshot_date: string; total_jpy: number; stocks_jpy: number; trust_jpy: number; btc_jpy: number; cash_jpy: number; free_cash_jpy: number }[])
    .map(({ snapshot_date, ...v }) => ({ date: snapshot_date, ...v }));

  const byMove = sessions.map((r, i) => ({ date: r.date, pct: port[i], sp: sp[i] })).sort((a, b) => b.pct - a.pct);

  const weeks = (await listWeeks(60)).filter((w) => w.week.startsWith(String(year)));
  const predictions = {
    ...weekStats(weeks),
    weeks: weeks.filter((w) => w.graded_at).reverse().map((w) => ({
      week: w.week, total: w.picks.length, hit: w.picks.filter((p) => p.result?.hit).length,
    })),
  };

  const meanSp = sp.reduce((s, x) => s + x, 0) / sp.length;
  const meanP = port.reduce((s, x) => s + x, 0) / port.length;
  const cov = port.reduce((s, x, i) => s + (x - meanP) * (sp[i] - meanSp), 0) / (port.length - 1);
  const varS = std(sp) ** 2;

  return {
    year,
    from: sessions[0].date,
    to: sessions[sessions.length - 1].date,
    sessions: sessions.length,
    port_return: series[series.length - 1].port,
    sp_return: series[series.length - 1].sp,
    max_dd: maxDrawdown(series.map((s) => s.port)),
    sp_max_dd: maxDrawdown(series.map((s) => s.sp)),
    vol: std(port) * Math.sqrt(252),
    sp_vol: std(sp) * Math.sqrt(252),
    beta: varS > 0 ? cov / varS : 0,
    win_rate: (port.filter((v) => v > 0).length / port.length) * 100,
    series,
    daily: sessions.map((r, i) => ({ date: r.date, pct: port[i] })),
    monthly,
    contributions,
    allocation,
    changes,
    assets,
    best: byMove.slice(0, 5),
    worst: byMove.slice(-5).reverse(),
    predictions,
  };
}

export async function getAnnualReport(year: number): Promise<AnnualReport | null> {
  const { data, error } = await getSupabase().from("settings").select("value").eq("key", KEY + year).maybeSingle();
  if (error) throw new Error(`年間総括の取得に失敗: ${error.message}`);
  return data ? (JSON.parse((data as { value: string }).value) as AnnualReport) : null;
}

/** 記録がある年の一覧（新しい順）と、総括の作成状況 */
export async function listAnnualYears(): Promise<{ year: number; generated_at: string | null }[]> {
  const db = getSupabase();
  const edge = async (ascending: boolean) => {
    const { data } = await db.from("report_log").select("report_date").order("report_date", { ascending }).limit(1);
    return data?.[0] ? Number((data[0] as { report_date: string }).report_date.slice(0, 4)) : null;
  };
  const [first, last] = [await edge(true), await edge(false)];
  if (!first || !last) return [];
  const years = Array.from({ length: last - first + 1 }, (_, i) => last - i);
  return Promise.all(years.map(async (year) => ({ year, generated_at: (await getAnnualReport(year))?.generated_at ?? null })));
}

const pct = (v: number) => `${v >= 0 ? "+" : ""}${v.toFixed(2)}%`;

export async function generateAnnualReport(year: number, requested?: unknown): Promise<AnnualReport> {
  const tier = await resolveTier("annual", requested);
  const s = await buildAnnualStats(year);
  const partial = s.to < `${year}-12-30`;
  const strategy = await getMacroStrategy();

  const system = `あなたはオーナー専属の投資レビュー担当です。1年間の実データを基に、本人が来年の意思決定を良くするための年間総括を書きます。
- 数字の羅列ではなく、数字から「なぜそうなったか」「何を変えるべきか」まで踏み込む。グラフは画面側で別に表示するので、表で数字を繰り返さない
- 提供データにない出来事・理由を作らない。推測は「推測」と明記する
- 良かった点だけでなく、失敗と偶然の寄与（運）も正直に指摘する
- 出力は日本語のMarkdown。次の見出しをこの順で使う:
## 年間総評
## 勝因と敗因
## 相場環境と自分の立ち回り
## 意思決定の癖
## 指数だけを持っていた場合との比較
## 週間予測の成績
## 来年の戦略と行動ルール
- 「来年の戦略と行動ルール」は、条件と行動が明確な番号付きルールを3〜5個
- 全体で3500字以内`;

  const user = `${year}年の総括${partial ? `（${s.to}時点の暫定版。年末までは未確定）` : ""}
記録期間: ${s.from} 〜 ${s.to}（${s.sessions}営業日）。成績は株式部分の日次騰落の複利連結（現金・入出金は含まない）。
ポートフォリオ ${pct(s.port_return)} / S&P500 ${pct(s.sp_return)}
最大下落率 ${pct(s.max_dd)} (S&P500 ${pct(s.sp_max_dd)}) / 年率ボラ ${s.vol.toFixed(1)}% (S&P500 ${s.sp_vol.toFixed(1)}%) / β ${s.beta.toFixed(2)} / 上昇日の割合 ${s.win_rate.toFixed(0)}%
${strategy ? `\n## オーナーの投資戦略（現在の設定）\n${strategy}` : ""}

## 月次（ポートフォリオ / S&P500 / 月末のVIX・米10年・USD/JPY・原油・金）
${s.monthly.map((m) => `- ${m.month}: ${pct(m.port)} / ${pct(m.sp)} / ${m.vix.toFixed(1)}・${m.tnx.toFixed(2)}%・${m.usdjpy.toFixed(1)}・${m.oil.toFixed(1)}・${m.gold.toFixed(0)}`).join("\n")}

## 銘柄別の寄与（ポイント・概算 / 保有営業日数）
${s.contributions.map((c) => `- ${c.ticker}: ${c.points >= 0 ? "+" : ""}${c.points.toFixed(2)}pt / ${c.days}日`).join("\n")}

## 銘柄の入れ替え
${s.changes.map((c) => `- ${c.month}: 追加 ${c.added.join(",") || "なし"} / 売却 ${c.removed.join(",") || "なし"}`).join("\n") || "- なし"}

## 月末の現金比率
${s.allocation.map((a) => `${a.month}:${a.cash.toFixed(0)}%`).join(" / ")}

## 値動きの大きかった日
上位: ${s.best.map((d) => `${d.date} ${pct(d.pct)}(S&P ${pct(d.sp)})`).join(" / ")}
下位: ${s.worst.map((d) => `${d.date} ${pct(d.pct)}(S&P ${pct(d.sp)})`).join(" / ")}

## 週間予測
${s.predictions.total ? `${s.predictions.hit}/${s.predictions.total} 的中。${s.predictions.byStars.filter((b) => b.total).map((b) => `★${b.stars}: ${b.hit}/${b.total}`).join(" / ")}` : "この年の答え合わせ実績はまだなし（「実績なし」と書き、評価しない）"}`;

  const analysis_md = await complete({ system, user, maxTokens: 16000, tier });
  const report: AnnualReport = { year, generated_at: new Date().toISOString(), partial, stats: s, analysis_md, tier };
  const { error } = await getSupabase()
    .from("settings")
    .upsert([{ key: KEY + year, value: JSON.stringify(report) }], { onConflict: "key" });
  if (error) throw new Error(`年間総括の保存に失敗: ${error.message}`);
  return report;
}
