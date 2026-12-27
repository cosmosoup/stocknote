import { getSupabase, loadPortfolio, getCashJpy, getMacroStrategy } from "./supabase";
import { fetchMarketData, adjustForSplits } from "./market";
import { fetchNews, newsToString } from "./news";
import { fetchMacroContext } from "./macro";
import { complete } from "./llm";
import { resolveTier } from "./aiMode";
import type { WeekRecord, WeekPick, WeekStats } from "@/types";

/**
 * 保有銘柄の週間予測（月曜に予測 → 金曜の終値で答え合わせ）。
 * 保存先は settings テーブルの `weekly:YYYY-MM-DD`（週の月曜日）。
 */

const DAY = 86400000;
const PREFIX = "weekly:";

/** 現在のJST日時（UTCのゲッターでJSTの値が読める Date） */
const jstNow = () => new Date(Date.now() + 9 * 3600000);
const ymd = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (date: string, n: number) => ymd(new Date(new Date(date + "T00:00:00Z").getTime() + n * DAY));

/** 予測の対象週（月曜の日付）。土日は翌週、平日はその週 */
export function targetWeek(now = jstNow()): string {
  const dow = now.getUTCDay();
  const diff = dow === 0 ? 1 : dow === 6 ? 2 : 1 - dow;
  return ymd(new Date(now.getTime() + diff * DAY));
}

// ───────────────────────── 価格 ─────────────────────────

interface Bar { date: string; close: number }

async function dailyBars(ticker: string): Promise<Bar[]> {
  const symbol = /^\d{4}$/.test(ticker) ? `${ticker}.T` : ticker;
  const res = await fetch(
    `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=1d&range=3mo`,
    { headers: { "User-Agent": "Mozilla/5.0" }, next: { revalidate: 0 }, signal: AbortSignal.timeout(15000) }
  );
  if (!res.ok) return [];
  const json = (await res.json()) as {
    chart?: { result?: Array<{ meta?: { gmtoffset?: number }; timestamp?: number[]; indicators?: { quote?: Array<{ close?: (number | null)[] }> } }> | null };
  };
  const r = json.chart?.result?.[0];
  const offset = r?.meta?.gmtoffset ?? 0;
  const bars: Bar[] = [];
  (r?.timestamp ?? []).forEach((t, i) => {
    const close = r?.indicators?.quote?.[0]?.close?.[i];
    if (close) bars.push({ date: ymd(new Date((t + offset) * 1000)), close });
  });
  const closes = bars.map((b) => b.close);
  adjustForSplits(closes);
  return bars.map((b, i) => ({ date: b.date, close: closes[i] }));
}

// ───────────────────────── 保存 ─────────────────────────

export async function listWeeks(limit = 60): Promise<WeekRecord[]> {
  const { data, error } = await getSupabase()
    .from("settings")
    .select("key, value")
    .like("key", `${PREFIX}%`)
    .order("key", { ascending: false })
    .limit(limit);
  if (error) throw new Error(`週間予測の取得に失敗: ${error.message}`);
  return (data as { value: string }[]).map((r) => JSON.parse(r.value) as WeekRecord);
}

async function saveWeek(rec: WeekRecord): Promise<void> {
  const { error } = await getSupabase()
    .from("settings")
    .upsert([{ key: PREFIX + rec.week, value: JSON.stringify(rec) }], { onConflict: "key" });
  if (error) throw new Error(`週間予測の保存に失敗: ${error.message}`);
}

export function weekStats(weeks: WeekRecord[]): WeekStats {
  const graded = weeks.flatMap((w) => w.picks).filter((p) => p.result);
  const tally = (list: WeekPick[]) => ({ total: list.length, hit: list.filter((p) => p.result!.hit).length });
  return {
    ...tally(graded),
    byStars: [5, 4, 3, 2, 1].map((stars) => ({ stars, ...tally(graded.filter((p) => p.confidence === stars)) })),
  };
}

/** 次の予測やレポートに渡す、過去の成績の要約 */
export function trackRecordText(weeks: WeekRecord[]): string {
  const s = weekStats(weeks);
  if (s.total === 0) return "過去の答え合わせ実績: まだなし";
  const stars = s.byStars.filter((b) => b.total).map((b) => `★${b.stars}: ${b.hit}/${b.total}`).join(" / ");
  const lessons = weeks.filter((w) => w.lesson).slice(0, 4).map((w) => `- ${w.week}週: ${w.lesson}`).join("\n");
  return `過去の答え合わせ実績: ${s.hit}/${s.total} 的中（${stars}）${lessons ? `\n直近の振り返り:\n${lessons}` : ""}`;
}

// ───────────────────────── 予測の作成 ─────────────────────────

const PREDICT_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["market_view", "picks"],
  properties: {
    market_view: { type: "string", description: "今週の相場全体の見立て（3文以内）" },
    picks: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["ticker", "direction", "confidence", "rationale", "risk"],
        properties: {
          ticker: { type: "string" },
          direction: { type: "string", enum: ["up", "down"] },
          confidence: { type: "integer", enum: [1, 2, 3, 4, 5] },
          rationale: { type: "string", description: "予測の根拠（提供データの数値・イベントを引用して2〜3文）" },
          risk: { type: "string", description: "予測が外れる条件（1文）" },
        },
      },
    },
  },
};

export async function createWeek(requested?: unknown): Promise<WeekRecord> {
  const tier = await resolveTier("weekly", requested);
  const now = jstNow();
  const week = targetWeek(now);
  const dow = now.getUTCDay();
  // 月曜9時(日本市場の開場)より後の作成は「週の途中」とし、基準値を作成時点の価格にする（後出しを防ぐ）
  const late = dow >= 2 && dow <= 5 ? true : dow === 1 && now.getUTCHours() >= 9;

  const portfolio = await loadPortfolio();
  const holdings = [...new Set(portfolio.map((p) => p.ticker))];
  const bars = new Map(await Promise.all(holdings.map(async (t) => [t, await dailyBars(t)] as const)));

  const [market, news, weeks, strategy] = await Promise.all([
    getCashJpy().then((c) => fetchMarketData(portfolio, c, { withTrend: true })),
    fetchNews(30),
    listWeeks(12),
    getMacroStrategy(),
  ]);
  const macro = await fetchMacroContext(market, holdings);

  const lines = holdings.map((t) => {
    const h = market.portfolio.find((e) => e.ticker === t)!;
    const b = bars.get(t) ?? [];
    const last = b.slice(-6).map((x) => `${x.date.slice(5)}:${x.close.toFixed(2)}`).join(" ");
    const tr = h.trend;
    const f = (v: number | null | undefined) => (v == null ? "—" : `${v >= 0 ? "+" : ""}${v.toFixed(1)}%`);
    return `- ${t}（${h.sector}）直近終値 ${last} ｜1週 ${f(tr?.ret_1w)} 1か月 ${f(tr?.ret_1m)} 3か月 ${f(tr?.ret_3m)} ｜50日線比 ${f(tr?.vs_ma50)} 200日線比 ${f(tr?.vs_ma200)} 高値比 ${f(tr?.dd_from_high)}`;
  });

  const system = `あなたは株式の週間見通しを担当するストラテジストです。保有銘柄ごとに、今週の最後の取引日の終値が基準値より上か下かを予測します。
【自信(★)の定義 — 正直な確率として付ける】
5=とても自信がある(的中確率70%以上) / 4=自信がある(63〜70%) / 3=少し自信がある(57〜63%) / 2=少し自信がない(52〜57%) / 1=自信がない(50〜52%)
- 1週間の方向はほぼ五分五分に近い。★5と★4は、明確なイベントや強い材料がある場合に限る
- 過去の答え合わせ実績がある場合、★ごとの的中率が定義より低ければ★を下げて補正し、外した理由を繰り返さない
- 根拠は提供データ（価格・トレンド・マクロ・イベント日程・決算予定・ニュース）だけを使う。記憶で事実を補わない
- 指数連動ETFは相場全体の見立てと整合させる。全銘柄を同じ方向にする場合は理由がある時だけ
- 日本語。picks には指定された全銘柄を1件ずつ含める`;

  const user = `対象週: ${week} 〜 ${addDays(week, 4)}
${trackRecordText(weeks)}
${strategy ? `\nオーナーの投資戦略:\n${strategy}` : ""}
${macro.text}

## 相場
S&P500 ${market.sp500.toFixed(0)} / NASDAQ ${market.nasdaq.toFixed(0)} / VIX ${market.vix.toFixed(1)} / 米10年 ${market.tnx.toFixed(2)}% / USD/JPY ${market.usdjpy.toFixed(2)} / F&G ${market.fear_greed}

## 予測対象の保有銘柄
${lines.join("\n")}

## ニュース
${newsToString(news)}`;

  const out = JSON.parse(await complete({ system, user, schema: PREDICT_SCHEMA, maxTokens: 12000, tier })) as {
    market_view: string;
    picks: { ticker: string; direction: "up" | "down"; confidence: number; rationale: string; risk: string }[];
  };

  const picks: WeekPick[] = holdings.flatMap((t) => {
    const p = out.picks.find((x) => x.ticker === t);
    const b = bars.get(t) ?? [];
    const base = late ? b[b.length - 1] : b.filter((x) => x.date < week).pop();
    return p && base ? [{ ...p, baseline: base.close, baseline_date: base.date }] : [];
  });
  if (picks.length === 0) throw new Error("予測を作成できませんでした（価格または予測結果が取得できません）");

  const rec: WeekRecord = { week, created_at: new Date().toISOString(), late, market_view: out.market_view, picks, tier };
  await saveWeek(rec);
  return rec;
}

// ───────────────────────── 答え合わせ ─────────────────────────

/** 対象週の金曜の米国終値が確定するのは、日本時間の土曜朝 */
const isClosed = (week: string) => jstNow().getTime() >= new Date(`${addDays(week, 5)}T06:00:00Z`).getTime();

export async function gradeWeek(rec: WeekRecord): Promise<WeekRecord | null> {
  if (rec.graded_at || !isClosed(rec.week)) return null;
  const end = addDays(rec.week, 4);
  for (const p of rec.picks) {
    const b = (await dailyBars(p.ticker)).filter((x) => x.date >= rec.week && x.date <= end).pop();
    if (!b) return null; // 価格が揃わない場合は次回に持ち越す
    const ret = (b.close / p.baseline - 1) * 100;
    p.result = { close: b.close, close_date: b.date, return_pct: ret, hit: p.direction === "up" ? ret > 0 : ret < 0 };
  }
  rec.graded_at = new Date().toISOString();

  // 振り返り（失敗しても採点結果は保存する）
  try {
    const news = await fetchNews(30);
    const out = JSON.parse(
      await complete({
        system: "あなたは予測の振り返りを行うアナリストです。当たり外れの理由を正直に分析し、次回に活かせる教訓を1つにまとめます。提供データにない出来事を作らず、理由が分からない場合は「特定できない」と書きます。日本語。",
        user: `対象週 ${rec.week}\n予測時の見立て: ${rec.market_view}\n${rec.picks.map((p) => `- ${p.ticker}: 予測 ${p.direction} ★${p.confidence} / 実績 ${p.result!.return_pct.toFixed(2)}% (${p.result!.hit ? "的中" : "外れ"}) / 根拠: ${p.rationale}`).join("\n")}\n\n## 直近ニュース\n${newsToString(news)}`,
        schema: {
          type: "object",
          additionalProperties: false,
          required: ["lesson", "reviews"],
          properties: {
            lesson: { type: "string" },
            reviews: {
              type: "array",
              items: {
                type: "object",
                additionalProperties: false,
                required: ["ticker", "review"],
                properties: { ticker: { type: "string" }, review: { type: "string", description: "1〜2文" } },
              },
            },
          },
        },
        maxTokens: 8000,
        tier: await resolveTier("weekly"),
      })
    ) as { lesson: string; reviews: { ticker: string; review: string }[] };
    rec.lesson = out.lesson;
    for (const p of rec.picks) p.result!.review = out.reviews.find((r) => r.ticker === p.ticker)?.review;
  } catch (err) {
    console.error("週間予測の振り返り生成に失敗:", err);
  }

  await saveWeek(rec);
  return rec;
}

export async function gradeDueWeeks(): Promise<number> {
  let n = 0;
  for (const w of (await listWeeks(8)).filter((w) => !w.graded_at)) {
    if (await gradeWeek(w)) n++;
  }
  return n;
}

/** 日次Cronから呼ぶ: 締まった週を採点し、月曜(JST)なら今週の予測を作る */
export async function runWeeklyTick(): Promise<void> {
  await gradeDueWeeks();
  const now = jstNow();
  if (now.getUTCDay() !== 1) return;
  const week = targetWeek(now);
  if (!(await listWeeks(2)).some((w) => w.week === week)) await createWeek();
}
