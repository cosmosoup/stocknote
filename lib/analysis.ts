import type { MarketData, HistoryPoint, TrendStats, PortfolioEval } from "@/types";
import { toSessions } from "./records";

/**
 * AIレポートに渡す「俯瞰・構造」の材料を機械的に算出する。
 * 日次の値動きではなく、中期トレンド・保有の偏り・セクターの資金の流れ・実績の相対成績を渡し、
 * アクション優先度を構造面から判断できるようにするためのもの。
 */

const pct = (v: number | null | undefined, d = 1): string =>
  v == null ? "—" : `${v >= 0 ? "+" : ""}${v.toFixed(d)}%`;

const trendLine = (t: TrendStats): string =>
  `1週 ${pct(t.ret_1w)} / 1か月 ${pct(t.ret_1m)} / 3か月 ${pct(t.ret_3m)} / 6か月 ${pct(t.ret_6m)} / 1年 ${pct(t.ret_1y)}` +
  ` | 50日線比 ${pct(t.vs_ma50)} / 200日線比 ${pct(t.vs_ma200)} | 1年高値比 ${pct(t.dd_from_high)}`;

// 広範なETF・コモディティ（単一銘柄集中リスクの判定対象から除外）
const isBroadFund = (e: PortfolioEval): boolean =>
  /ETF$/.test(e.sector ?? "") || e.sector === "コモディティ";

const LABELS: Record<string, string> = {
  sp500: "S&P500", nasdaq: "NASDAQ", vix: "VIX(水準)", tnx: "米10年金利(水準)",
  usdjpy: "USD/JPY", gold: "Gold", oil: "WTI原油",
};

/** 市場全体の中期トレンドと、そこから機械的に読み取れる局面判定 */
function marketStructure(market: MarketData): string {
  const t = market.trends;
  if (!t || Object.keys(t).length === 0) return "";
  const lines = Object.keys(LABELS)
    .filter((k) => t[k])
    .map((k) => `- ${LABELS[k]}: ${trendLine(t[k])}`);

  const facts: string[] = [];
  const sp = t.sp500;
  if (sp?.vs_ma200 != null) {
    facts.push(`S&P500は200日線の${sp.vs_ma200 >= 0 ? "上" : "下"}（${pct(sp.vs_ma200)}）、1年高値から${pct(sp.dd_from_high)}`);
  }
  if (t.nasdaq?.ret_3m != null && sp?.ret_3m != null) {
    const rel = t.nasdaq.ret_3m - sp.ret_3m;
    facts.push(`直近3か月のNASDAQ対S&P500は${rel >= 0 ? "+" : ""}${rel.toFixed(1)}pt（${rel >= 0 ? "成長株優位" : "成長株劣位"}）`);
  }
  if (t.vix) {
    facts.push(`VIX ${market.vix.toFixed(1)}（1年高値比${pct(t.vix.dd_from_high)}、3か月前比${pct(t.vix.ret_3m)}）`);
  }
  if (t.usdjpy?.ret_3m != null) {
    facts.push(`USD/JPYは3か月で${pct(t.usdjpy.ret_3m)}（${t.usdjpy.ret_3m >= 0 ? "円安方向" : "円高方向"}）、200日線比${pct(t.usdjpy.vs_ma200)}`);
  }
  return `\n## 市場の構造（中期トレンド・日足終値ベース）\n${lines.join("\n")}\n\n### 機械判定の事実\n${facts.map((f) => `- ${f}`).join("\n")}`;
}

/** 米国11セクターの中期ローテーション（3か月騰落の強い順） */
function sectorRotation(market: MarketData): string {
  const sectors = (market.sector_heatmap ?? []).filter((s) => s.trend);
  if (sectors.length === 0) return "";
  const spRet3m = market.trends?.sp500?.ret_3m ?? null;
  const spRet1m = market.trends?.sp500?.ret_1m ?? null;
  const sorted = [...sectors].sort((a, b) => (b.trend!.ret_3m ?? -999) - (a.trend!.ret_3m ?? -999));
  const lines = sorted.map((s) => {
    const t = s.trend!;
    const rel3 = t.ret_3m != null && spRet3m != null ? ` (対S&P ${pct(t.ret_3m - spRet3m)})` : "";
    const rel1 = t.ret_1m != null && spRet1m != null ? ` (対S&P ${pct(t.ret_1m - spRet1m)})` : "";
    return `- ${s.sector}(${s.ticker}): 1か月 ${pct(t.ret_1m)}${rel1} / 3か月 ${pct(t.ret_3m)}${rel3} / 200日線比 ${pct(t.vs_ma200)} ／参考:前日比 ${pct(s.change_pct)}`;
  });
  return `\n## セクター・ローテーション（米国11セクターETF・3か月騰落の強い順）\n${lines.join("\n")}`;
}

/** 保有ポートフォリオの構造（偏り・通貨・セクター・トレンド状態） */
function portfolioStructure(market: MarketData): string {
  const p = market.portfolio;
  if (p.length === 0) return "";
  const byWeight = [...p].sort((a, b) => b.weight - a.weight);
  const cashW = Math.max(0, 100 - p.reduce((s, e) => s + e.weight, 0));

  const usdW = p.filter((e) => !e.is_jpy).reduce((s, e) => s + e.weight, 0);
  const jpyW = p.filter((e) => e.is_jpy).reduce((s, e) => s + e.weight, 0);
  const usdHoldingsUsd = p.filter((e) => !e.is_jpy).reduce((s, e) => s + e.current_price * e.shares, 0);
  const fxPerYen = usdHoldingsUsd / 10000;

  const sectorMap = new Map<string, number>();
  for (const e of p) sectorMap.set(e.sector ?? "その他", (sectorMap.get(e.sector ?? "その他") ?? 0) + e.weight);
  const sectorLine = [...sectorMap.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([s, w]) => `${s} ${w.toFixed(1)}%`)
    .join(" / ");

  const singles = p.filter((e) => !isBroadFund(e));
  const singlesW = singles.reduce((s, e) => s + e.weight, 0);
  const fundsW = p.reduce((s, e) => s + e.weight, 0) - singlesW;

  // 実効エクスポージャー（概算）: ETFは銘柄数ではなく「何に連動しているか」で見る
  // 全世界ETFの米国比率は約62%と仮定（概算）。米国上場の個別株は米国企業とみなす（ADRは概算）
  const usShare: Record<string, number> = { "米国ETF": 1, "全世界ETF": 0.62, "先進国ETF": 0, "新興国ETF": 0 };
  let usEq = 0, nonUsEq = 0, bondW = 0, cmdW = 0;
  for (const e of p) {
    const sec = e.sector ?? "";
    if (sec === "債券ETF") bondW += e.weight;
    else if (sec === "コモディティ") cmdW += e.weight;
    else if (sec in usShare) { usEq += e.weight * usShare[sec]; nonUsEq += e.weight * (1 - usShare[sec]); }
    else if (e.is_jpy) nonUsEq += e.weight;
    else usEq += e.weight;
  }

  // 保有構成の中期リターン概算（現保有を期間初から持っていた場合・現地通貨ベース・為替除く）
  const withTrend = p.filter((e) => e.trend);
  const wSum = withTrend.reduce((s, e) => s + e.weight, 0);
  const wAvg = (pick: (t: TrendStats) => number | null): number | null => {
    const rows = withTrend.filter((e) => pick(e.trend!) != null);
    const w = rows.reduce((s, e) => s + e.weight, 0);
    return w > 0 ? rows.reduce((s, e) => s + pick(e.trend!)! * e.weight, 0) / w : null;
  };
  const spT = market.trends?.sp500;
  const perfLine = withTrend.length > 0
    ? [
        ["1か月", wAvg((t) => t.ret_1m), spT?.ret_1m],
        ["3か月", wAvg((t) => t.ret_3m), spT?.ret_3m],
        ["6か月", wAvg((t) => t.ret_6m), spT?.ret_6m],
      ]
        .map(([label, mine, sp]) => `${label}: 保有構成 ${pct(mine as number | null)} 対 S&P500 ${pct(sp as number | null | undefined)}`)
        .join(" / ")
    : "";

  const holdingLines = byWeight.map((e) => {
    const t = e.trend ? trendLine(e.trend) : "中期データなし";
    const note = e.trend?.split_adjusted ? "（株式分割を検知し価格補正済み）" : "";
    return `- ${e.ticker}（構成比${e.weight.toFixed(1)}%・${e.sector ?? "その他"}）: ${t}${note} | 含損益 ${pct(e.gain_pct)}`;
  });

  // 構造上の注目点（機械抽出）
  const flags: string[] = [];
  for (const e of singles) {
    if (e.weight >= 8) flags.push(`${e.ticker}が個別株で構成比${e.weight.toFixed(1)}%と大きい（単一銘柄集中）`);
  }
  if (singlesW >= 25) flags.push(`個別株の合計が構成比${singlesW.toFixed(1)}%`);
  const topSector = [...sectorMap.entries()].filter(([s]) => !/ETF$/.test(s) && s !== "コモディティ").sort((a, b) => b[1] - a[1])[0];
  if (topSector && topSector[1] >= 15) flags.push(`個別株で最大のセクターは${topSector[0]}（構成比${topSector[1].toFixed(1)}%）`);
  if (cashW >= 5) flags.push(`現金比率 ${cashW.toFixed(1)}%（待機資金あり）`);
  for (const e of p) {
    const t = e.trend;
    if (!t) continue;
    if (t.vs_ma200 != null && t.vs_ma200 < -2) flags.push(`${e.ticker}は200日線を下回っている（${pct(t.vs_ma200)}）`);
    if (t.dd_from_high != null && t.dd_from_high <= -15) flags.push(`${e.ticker}は1年高値から${pct(t.dd_from_high)}下落`);
    if (t.ret_3m != null && spT?.ret_3m != null && t.ret_3m - spT.ret_3m <= -10) {
      flags.push(`${e.ticker}は3か月でS&P500を${(spT.ret_3m - t.ret_3m).toFixed(1)}pt下回る`);
    }
    if (t.vs_ma50 != null && t.vs_ma50 >= 15) flags.push(`${e.ticker}は50日線から${pct(t.vs_ma50)}乖離（短期過熱）`);
  }

  return `
## ポートフォリオの構造
- 構成: 株式等 ${(100 - cashW).toFixed(1)}% / 現金 ${cashW.toFixed(1)}%（総資産比）
- 分散型ファンド（指数・全世界・地域ETF等）: ${fundsW.toFixed(1)}% / 個別株: ${singlesW.toFixed(1)}%
  ※ VOO・VTなどの分散型ファンドは数百〜数千銘柄に連動しており、「1銘柄に集中している」とは見なさない。評価対象は下の実効エクスポージャー（何の経済要因・地域・通貨・金利にさらされているか）
- 実効エクスポージャー（概算）: 米国株式 ${usEq.toFixed(1)}% / 米国以外の株式 ${nonUsEq.toFixed(1)}% / 債券 ${bondW.toFixed(1)}% / コモディティ ${cmdW.toFixed(1)}% / 現金 ${cashW.toFixed(1)}%（全世界ETFの米国比率を約62%と仮定）
- 通貨: USD建て ${usdW.toFixed(1)}% / JPY建て ${jpyW.toFixed(1)}%（USD/JPY ±1円 → 評価額 ±${fxPerYen.toFixed(1)}万円）
- 保有の内訳（種別）: ${sectorLine}
- 個別株の最大保有: ${singles.length ? [...singles].sort((a, b) => b.weight - a.weight).slice(0, 3).map((e) => `${e.ticker} ${e.weight.toFixed(1)}%`).join(" / ") : "なし"}
${perfLine ? `- 現在の保有構成を期間初から保有していた場合の概算（現地通貨・為替除く）: ${perfLine}\n` : ""}
### 銘柄別の中期トレンド
${holdingLines.join("\n")}

### 構造上の注目点（機械抽出）
${flags.length ? flags.map((f) => `- ${f}`).join("\n") : "- 特記事項なし"}`;
}

/** 記録（report_log）ベースの実績: 保有ポートフォリオ vs S&P500 の期間別成績とドローダウン */
function recordedPerformance(history: HistoryPoint[]): string {
  // 週末・米国祝日の記録は前営業日と同じ値動きのため除外
  const days = toSessions(history)
    .map((h) => ({ p: h.daily_pct ?? 0, s: h.sp500_chg ?? 0 }));
  if (days.length < 5) return "";

  const cum = (arr: typeof days, key: "p" | "s") =>
    (arr.reduce((m, d) => m * (1 + d[key] / 100), 1) - 1) * 100;
  const windows: [string, number][] = [["直近1週間", 5], ["直近1か月", 21], ["直近3か月", 63], [`記録開始来(${days.length}営業日)`, days.length]];
  const lines = windows
    .filter(([, n], i, a) => n <= days.length && (i === a.length - 1 || n < days.length))
    .map(([label, n]) => {
      const slice = days.slice(-n);
      const mine = cum(slice, "p");
      const sp = cum(slice, "s");
      return `- ${label}: ポートフォリオ ${pct(mine)} / S&P500 ${pct(sp)} / 差 ${pct(mine - sp)}`;
    });

  let mul = 1, peak = 1, maxDd = 0;
  for (const d of days) {
    mul *= 1 + d.p / 100;
    if (mul > peak) peak = mul;
    maxDd = Math.min(maxDd, (mul / peak - 1) * 100);
  }
  const curDd = (mul / peak - 1) * 100;

  // 実測β（直近120営業日の日次騰落の回帰）
  const recent = days.slice(-120);
  const mp = recent.reduce((a, d) => a + d.p, 0) / recent.length;
  const ms = recent.reduce((a, d) => a + d.s, 0) / recent.length;
  const cov = recent.reduce((a, d) => a + (d.p - mp) * (d.s - ms), 0);
  const varS = recent.reduce((a, d) => a + (d.s - ms) ** 2, 0);
  const beta = varS > 0 ? (cov / varS).toFixed(2) : "—";
  return `\n## 記録ベースの実績（保有銘柄の日次騰落を複利連結。入出金・銘柄入替の影響を除いた値動きの成績）\n${lines.join("\n")}\n- 記録上のピークからの現在の下落率: ${pct(curDd)} / 期間内の最大下落率: ${pct(maxDd)}\n- 株式部分の対S&P500β（直近${recent.length}営業日の実測）: ${beta}（株価シナリオの影響額は「株式評価額×β×S&P500の変化率」で計算すること）`;
}

/** AIに渡す構造分析の材料一式 */
export function buildStructureContext(market: MarketData, history: HistoryPoint[]): string {
  return [marketStructure(market), sectorRotation(market), portfolioStructure(market), recordedPerformance(history)]
    .filter(Boolean)
    .join("\n");
}
