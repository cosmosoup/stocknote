import type { MarketData, PortfolioEval } from "@/types";
import { adjustForSplits } from "./market";
import { UNIVERSE, BENCHMARK, type UniverseItem } from "./universe";

/**
 * 保有の有無に関わらず、全候補を同じ土俵で比較するスクリーニング。
 * 1) 3年分の日足から、モメンタム・トレンド・ボラ・β・最大下落・リスク調整後リターン・過去の勝率を算出
 * 2) 保有ポートフォリオとの相関と、追加投入した場合のポートフォリオのボラ変化を算出
 * 3) 各セクター上位の個別株には、ファンダメンタル（予想PER・成長・利益率・目標株価余力・EPS修正・決算日）を付与
 * 4) 定量スコアとファンダメンタルスコアを合成し、セクターを横断した順位を作る
 * ※ スコアは「今回の母集団の中での相対順位」であり、絶対的な良し悪しや将来の保証ではない。
 *   過去統計は重複する期間を含み、母集団が現存する大型株中心のため生存者バイアスがある。
 */

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ───────────────────────── データ取得 ─────────────────────────

interface Series { dates: string[]; closes: number[] }

async function fetchSeries(symbol: string, range = "3y"): Promise<Series | null> {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=1d&range=${range}`;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(url, {
        headers: { "User-Agent": UA, Accept: "application/json" },
        signal: AbortSignal.timeout(15000),
        next: { revalidate: 0 },
      });
      if (res.status === 429 || res.status >= 500) {
        await sleep(700 * (attempt + 1));
        continue;
      }
      if (!res.ok) return null;
      const json = (await res.json()) as {
        chart?: { result?: Array<{ timestamp?: number[]; indicators?: { quote?: Array<{ close?: (number | null)[] }>; adjclose?: Array<{ adjclose?: (number | null)[] }> } }> | null };
      };
      const r = json.chart?.result?.[0];
      const ts = r?.timestamp;
      const close = r?.indicators?.quote?.[0]?.close;
      const adj = r?.indicators?.adjclose?.[0]?.adjclose;
      if (!ts || !close) return null;
      const dates: string[] = [];
      const closes: number[] = [];
      for (let i = 0; i < ts.length; i++) {
        const v = adj?.[i] ?? close[i]; // 配当調整済みの終値（総リターン）を優先
        if (typeof v === "number" && v > 0) {
          dates.push(new Date(ts[i] * 1000).toISOString().slice(0, 10));
          closes.push(v);
        }
      }
      if (closes.length < 30) return null;
      adjustForSplits(closes); // 補正されていない分割（例: 日本のETF）を検知して揃える
      return { dates, closes };
    } catch {
      await sleep(400);
    }
  }
  return null;
}

/** 同時実行数を制限して並列処理（Yahooのレート制限対策） */
async function pool<T, R>(items: T[], limit: number, fn: (x: T) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i]);
      }
    })
  );
  return out;
}

/** 基準カレンダーの日付に合わせる（欠けた日は直前の値で埋める。系列の開始前は null） */
function align(series: Series, calendar: string[]): (number | null)[] {
  const map = new Map<string, number>();
  series.dates.forEach((d, i) => map.set(d, series.closes[i]));
  const out: (number | null)[] = [];
  let last: number | null = null;
  for (const d of calendar) {
    const v = map.get(d);
    if (v != null) last = v;
    out.push(last);
  }
  return out;
}

// ───────────────────────── 定量指標 ─────────────────────────

const mean = (a: number[]): number => a.reduce((s, v) => s + v, 0) / a.length;
const std = (a: number[]): number => {
  const m = mean(a);
  return Math.sqrt(a.reduce((s, v) => s + (v - m) ** 2, 0) / Math.max(1, a.length - 1));
};
const dailyReturns = (c: number[]): number[] => c.slice(1).map((v, i) => v / c[i] - 1);

function corr(a: number[], b: number[]): number | null {
  if (a.length !== b.length || a.length < 30) return null;
  const sa = std(a), sb = std(b);
  if (sa === 0 || sb === 0) return null;
  const ma = mean(a), mb = mean(b);
  const cov = a.reduce((s, v, i) => s + (v - ma) * (b[i] - mb), 0) / (a.length - 1);
  return cov / (sa * sb);
}

interface Metrics {
  n: number;
  ret_1m: number | null; ret_3m: number | null; ret_6m: number | null; ret_12m: number | null;
  mom_12_1: number | null;
  vs_ma50: number | null; vs_ma200: number | null;
  vol: number | null; beta: number | null; max_dd: number | null;
  sharpe: number | null;
  hit_excess: number | null; hit_abs: number | null; avg_excess: number | null; expectancy: number | null; windows: number;
  rets252: number[]; // 直近252営業日の日次リターン（ポートフォリオとの相関計算用）
}

function computeMetrics(aligned: (number | null)[], spyAligned: number[], rf: number): Metrics | null {
  const start = aligned.findIndex((v) => v != null);
  if (start < 0) return null;
  const c = aligned.slice(start) as number[];
  const s = spyAligned.slice(start);
  const N = c.length;
  if (N < 130) return null;

  const retK = (arr: number[], k: number): number | null => (arr.length > k ? arr[arr.length - 1] / arr[arr.length - 1 - k] - 1 : null);
  const ret_12m = retK(c, 252);
  const mom_12_1 = N > 252 ? c[N - 1 - 21] / c[N - 1 - 252] - 1 : null;
  const ma = (k: number): number | null => (N >= k ? mean(c.slice(N - k)) : null);
  const ma50 = ma(50), ma200 = ma(200);

  const cr = dailyReturns(c);
  const sr = dailyReturns(s);
  const L = Math.min(252, cr.length);
  const crL = cr.slice(-L), srL = sr.slice(-L);
  const vol = std(crL) * Math.sqrt(252);
  const varS = std(srL) ** 2;
  const cc = corr(crL, srL);
  const beta = varS > 0 && cc != null ? (cc * std(crL)) / Math.sqrt(varS) : null;

  const ddSlice = c.slice(-Math.min(N, 756));
  let peak = ddSlice[0], maxDd = 0;
  for (const v of ddSlice) {
    if (v > peak) peak = v;
    maxDd = Math.min(maxDd, v / peak - 1);
  }

  // 63営業日（約3か月）の重複窓での勝率・期待値
  const abs: number[] = [], exc: number[] = [];
  for (let i = 63; i < N; i++) {
    const rc = c[i] / c[i - 63] - 1;
    const rs = s[i] / s[i - 63] - 1;
    abs.push(rc);
    exc.push(rc - rs);
  }
  let hit_excess: number | null = null, hit_abs: number | null = null, avg_excess: number | null = null, expectancy: number | null = null;
  if (abs.length >= 60) {
    hit_excess = exc.filter((v) => v > 0).length / exc.length;
    hit_abs = abs.filter((v) => v > 0).length / abs.length;
    avg_excess = mean(exc);
    const wins = abs.filter((v) => v > 0), losses = abs.filter((v) => v <= 0);
    expectancy = hit_abs * (wins.length ? mean(wins) : 0) - (1 - hit_abs) * (losses.length ? Math.abs(mean(losses)) : 0);
  }

  return {
    n: N,
    ret_1m: retK(c, 21), ret_3m: retK(c, 63), ret_6m: retK(c, 126), ret_12m,
    mom_12_1,
    vs_ma50: ma50 ? c[N - 1] / ma50 - 1 : null,
    vs_ma200: ma200 ? c[N - 1] / ma200 - 1 : null,
    vol, beta, max_dd: maxDd,
    sharpe: ret_12m != null && vol > 0 ? (ret_12m - rf) / vol : null,
    hit_excess, hit_abs, avg_excess, expectancy, windows: abs.length,
    rets252: crL,
  };
}

// ───────────────────────── ファンダメンタル（Yahoo quoteSummary） ─────────────────────────

interface Fundamentals {
  upside: number | null; recMean: number | null; nAnalysts: number | null;
  fwdPE: number | null; peg: number | null;
  revGrowth: number | null; epsGrowthNext: number | null; epsRevision90: number | null;
  roe: number | null; opMargin: number | null; debtToEquity: number | null;
  shortPct: number | null; nextEarnings: string | null;
}

let session: { cookie: string; crumb: string; at: number } | null = null;

async function getSession(): Promise<{ cookie: string; crumb: string } | null> {
  if (session && Date.now() - session.at < 10 * 60 * 1000) return session;
  try {
    const r1 = await fetch("https://fc.yahoo.com", { headers: { "User-Agent": UA }, redirect: "manual", signal: AbortSignal.timeout(10000) });
    const cookies = (r1.headers.getSetCookie?.() ?? []).map((c) => c.split(";")[0]).join("; ");
    if (!cookies) return null;
    const r2 = await fetch("https://query1.finance.yahoo.com/v1/test/getcrumb", { headers: { "User-Agent": UA, Cookie: cookies }, signal: AbortSignal.timeout(10000) });
    const crumb = (await r2.text()).trim();
    if (!r2.ok || !crumb || crumb.length > 40) return null;
    session = { cookie: cookies, crumb, at: Date.now() };
    return session;
  } catch {
    return null;
  }
}

type Raw = { raw?: number; fmt?: string } | undefined;
const rv = (o: Raw): number | null => (typeof o?.raw === "number" && isFinite(o.raw) ? o.raw : null);

async function fetchFundamentals(symbol: string): Promise<Fundamentals | null> {
  const s = await getSession();
  if (!s) return null;
  const modules = "financialData,defaultKeyStatistics,calendarEvents,earningsTrend";
  try {
    const res = await fetch(
      `https://query2.finance.yahoo.com/v10/finance/quoteSummary/${encodeURIComponent(symbol)}?modules=${modules}&crumb=${encodeURIComponent(s.crumb)}`,
      { headers: { "User-Agent": UA, Cookie: s.cookie }, signal: AbortSignal.timeout(15000), next: { revalidate: 0 } }
    );
    if (!res.ok) return null;
    const j = (await res.json()) as { quoteSummary?: { result?: Array<Record<string, any>> | null } };
    const r = j.quoteSummary?.result?.[0];
    if (!r) return null;
    const f = r.financialData ?? {}, k = r.defaultKeyStatistics ?? {}, ce = r.calendarEvents ?? {};
    const price = rv(f.currentPrice), target = rv(f.targetMeanPrice);
    const trend = (r.earningsTrend?.trend ?? []) as Array<Record<string, any>>;
    const t1y = trend.find((t) => t.period === "+1y") ?? {};
    const cur = rv(t1y.epsTrend?.current), ago = rv(t1y.epsTrend?.["90daysAgo"]);
    const ed = (ce.earnings?.earningsDate ?? []) as Array<{ fmt?: string }>;
    return {
      upside: price && target ? target / price - 1 : null,
      recMean: rv(f.recommendationMean),
      nAnalysts: rv(f.numberOfAnalystOpinions),
      fwdPE: rv(k.forwardPE),
      peg: rv(k.pegRatio),
      revGrowth: rv(f.revenueGrowth),
      epsGrowthNext: rv(t1y.growth),
      epsRevision90: cur != null && ago != null && ago !== 0 ? (cur - ago) / Math.abs(ago) : null,
      roe: rv(f.returnOnEquity),
      opMargin: rv(f.operatingMargins),
      debtToEquity: rv(f.debtToEquity),
      shortPct: rv(k.shortPercentOfFloat),
      nextEarnings: ed.map((d) => d.fmt).find((d) => d && d >= new Date().toISOString().slice(0, 10)) ?? null, // 過去日付は除外
    };
  } catch {
    return null;
  }
}

// ───────────────────────── スコアリング ─────────────────────────

type Stat = { m: number; s: number };
const statOf = (vals: (number | null)[]): Stat => {
  const v = vals.filter((x): x is number => x != null && isFinite(x));
  return v.length >= 5 ? { m: mean(v), s: std(v) || 1 } : { m: 0, s: 1 };
};
const z = (v: number | null, st: Stat): number | null => (v == null ? null : Math.max(-2.5, Math.min(2.5, (v - st.m) / st.s)));
const avg = (vals: (number | null)[]): number | null => {
  const v = vals.filter((x): x is number => x != null);
  return v.length ? mean(v) : null;
};

interface Row {
  item: UniverseItem;
  held: boolean;
  m: Metrics;
  quantRaw: number | null;   // 合成した素点
  quant: number | null;      // 母集団内パーセンタイル(0-100)
  fund?: Fundamentals | null;
  fundScore?: number | null;
  final: number | null;
  corrPf: number | null;
  dVol: number | null;       // +3%投入時のポートフォリオ年率ボラ変化(pt)
}

const pct0 = (v: number | null | undefined, d = 0): string => (v == null ? "—" : `${v >= 0 ? "+" : ""}${(v * 100).toFixed(d)}%`);
const pctU = (v: number | null | undefined, d = 0): string => (v == null ? "—" : `${(v * 100).toFixed(d)}%`); // 符号なし（ボラ等）
const num = (v: number | null | undefined, d = 1): string => (v == null ? "—" : v.toFixed(d));

function percentile(v: number, sorted: number[]): number {
  if (sorted.length === 0) return 50;
  let c = 0;
  for (const x of sorted) if (x <= v) c++;
  return (c / sorted.length) * 100;
}

function fundLine(f: Fundamentals | null | undefined): string {
  if (!f) return "ファンダ: 未取得";
  const parts = [
    `予想PER ${num(f.fwdPE)}${f.peg != null ? `・PEG ${num(f.peg, 2)}` : ""}`,
    `来期EPS成長 ${pct0(f.epsGrowthNext)}・EPS予想の90日修正 ${pct0(f.epsRevision90)}`,
    `売上成長 ${pct0(f.revGrowth)}・営業利益率 ${pct0(f.opMargin)}・ROE ${pct0(f.roe)}`,
    `目標株価余力 ${pct0(f.upside)}（推奨平均 ${num(f.recMean)}/5・${f.nAnalysts ?? "—"}人）`,
    `次回決算 ${f.nextEarnings ?? "—"}`,
  ];
  return parts.join("｜");
}

function rowLine(r: Row, rank?: number): string {
  const m = r.m;
  const head = `${rank != null ? `${rank}. ` : ""}${r.item.ticker}（${r.item.name}／${r.item.sector}）${r.held ? "★保有" : ""} 総合${num(r.final, 0)}（定量${num(r.quant, 0)}${r.fundScore != null ? `・ファンダ${num(r.fundScore, 0)}` : ""}）`;
  const perf = `1M ${pct0(m.ret_1m, 1)} 3M ${pct0(m.ret_3m, 1)} 6M ${pct0(m.ret_6m, 1)} 12M ${pct0(m.ret_12m, 1)}・200日線比 ${pct0(m.vs_ma200, 1)}`;
  const risk = `ボラ ${pctU(m.vol)}（年率）・β ${num(m.beta, 2)}・最大下落(3年) ${pct0(m.max_dd)}・シャープ ${num(m.sharpe, 2)}`;
  const win = `3か月勝率(対S&P500) ${m.hit_excess != null ? (m.hit_excess * 100).toFixed(0) + "%" : "—"}・平均超過 ${pct0(m.avg_excess, 1)}・3か月期待値(絶対) ${pct0(m.expectancy, 1)}`;
  const pf = `保有PFとの相関 ${num(r.corrPf, 2)}・3%投入でPFボラ ${r.dVol != null ? (r.dVol >= 0 ? "+" : "") + r.dVol.toFixed(2) + "pt" : "—"}`;
  const fund = r.item.kind === "stock" ? `\n   ${fundLine(r.fund)}` : "";
  return `${head}\n   ${perf}｜${risk}\n   ${win}｜${pf}${fund}`;
}

// ───────────────────────── 実行 ─────────────────────────

export interface ScreeningResult {
  text: string;
  ok: boolean;
  note: string;
}

export async function runScreening(market: MarketData): Promise<ScreeningResult> {
  const holdings: PortfolioEval[] = market.portfolio;
  const holdSym = (e: PortfolioEval) => (/^\d{4}$/.test(e.ticker) ? `${e.ticker}.T` : e.ticker);

  // 無リスク金利（米3か月国債）。取得できなければ4%
  let rf = 0.04;
  try {
    const t = await (await fetch("https://fred.stlouisfed.org/graph/fredgraph.csv?id=DGS3MO&cosd=" + new Date(Date.now() - 20 * 86400000).toISOString().slice(0, 10), { signal: AbortSignal.timeout(10000) })).text();
    const last = t.trim().split("\n").map((l) => parseFloat(l.split(",")[1])).filter((v) => !isNaN(v)).pop();
    if (last) rf = last / 100;
  } catch { /* 既定値を使う */ }

  // 1) 価格系列の一括取得（ベンチマーク + 母集団 + 保有銘柄）
  const symbols = Array.from(new Set([BENCHMARK, ...UNIVERSE.map((u) => u.ticker), ...holdings.map(holdSym)]));
  const fetched = await pool(symbols, 10, async (s) => [s, await fetchSeries(s)] as const);
  const seriesMap = new Map<string, Series>();
  for (const [s, ser] of fetched) if (ser) seriesMap.set(s, ser);
  const spy = seriesMap.get(BENCHMARK);
  if (!spy) return { text: "", ok: false, note: "ベンチマーク(SPY)を取得できず、スクリーニングを実施できませんでした" };
  const ok = [...seriesMap.keys()].length;
  if (ok < symbols.length * 0.5) return { text: "", ok: false, note: `価格データの取得率が低く(${ok}/${symbols.length})、スクリーニングを実施できませんでした` };

  const calendar = spy.dates;
  const spyAligned = spy.closes;
  const alignedOf = (s: string): (number | null)[] | null => {
    const ser = seriesMap.get(s);
    return ser ? align(ser, calendar) : null;
  };

  // 2) 保有ポートフォリオの日次リターン（総資産に対する比率で加重。現金は0%リターン）
  const L = 252;
  const pfRets = new Array<number>(L).fill(0);
  let pfOk = false;
  for (const e of holdings) {
    const a = alignedOf(holdSym(e));
    if (!a) continue;
    const tail = a.slice(-(L + 1));
    if (tail.length < L + 1 || tail.some((v) => v == null)) continue;
    const r = dailyReturns(tail as number[]);
    for (let i = 0; i < L; i++) pfRets[i] += (e.weight / 100) * r[i];
    pfOk = true;
  }
  const pfVol = pfOk ? std(pfRets) : null;

  // 3) 全候補の指標
  const heldSet = new Set(holdings.map(holdSym));
  const calc = (item: UniverseItem | { ticker: string; name: string; sector: string; kind: UniverseItem["kind"] }): Row | null => {
    const a = alignedOf(item.ticker);
    if (!a) return null;
    const m = computeMetrics(a, spyAligned, rf);
    if (!m) return null;
    let corrPf: number | null = null, dVol: number | null = null;
    if (pfOk && pfVol != null && m.rets252.length === L) {
      corrPf = corr(m.rets252, pfRets);
      const w = 0.03; // 現金から3%を投入した場合
      const combined = pfRets.map((v, i) => v + w * m.rets252[i]);
      dVol = (std(combined) - pfVol) * Math.sqrt(252) * 100;
    }
    return { item: item as UniverseItem, held: heldSet.has(item.ticker), m, quantRaw: null, quant: null, final: null, corrPf, dVol };
  };

  const universeRows = UNIVERSE.map(calc).filter((r): r is Row => r !== null);
  if (universeRows.length < 30) return { text: "", ok: false, note: "有効な候補が少なく、スクリーニングを実施できませんでした" };

  // 保有銘柄（比較用）。母集団に含まれるものは母集団側の行を使い、含まれないもの(VOO/VT等)は別途計算
  const holdRows: Row[] = [];
  for (const e of holdings) {
    const sym = holdSym(e);
    const inUni = universeRows.find((r) => r.item.ticker === sym);
    if (inUni) { holdRows.push(inUni); continue; }
    const r = calc({ ticker: sym, name: e.ticker, sector: e.sector ?? "保有", kind: "asset_etf" });
    if (r) { r.held = true; holdRows.push(r); }
  }

  // 4) 定量スコア（母集団の分布に対する標準化 → 合成 → パーセンタイル）
  const col = (f: (m: Metrics) => number | null) => statOf(universeRows.map((r) => f(r.m)));
  const st = {
    mom12: col((m) => m.mom_12_1), r6: col((m) => m.ret_6m), r3: col((m) => m.ret_3m),
    ma200: col((m) => m.vs_ma200), ma50: col((m) => m.vs_ma50),
    sharpe: col((m) => m.sharpe), vol: col((m) => m.vol), dd: col((m) => (m.max_dd == null ? null : Math.abs(m.max_dd))),
    hit: col((m) => m.hit_excess),
  };
  const compose = (m: Metrics): number | null => {
    const mom = avg([z(m.mom_12_1, st.mom12), z(m.ret_6m, st.r6), z(m.ret_3m, st.r3)]);
    const trend = avg([z(m.vs_ma200, st.ma200), z(m.vs_ma50, st.ma50)]);
    const riskAdj = z(m.sharpe, st.sharpe);
    const stabZ = [z(m.vol, st.vol), z(m.max_dd == null ? null : Math.abs(m.max_dd), st.dd)].map((v) => (v == null ? null : -v));
    const stability = avg(stabZ);
    const hit = z(m.hit_excess, st.hit);
    const parts: [number | null, number][] = [[mom, 0.30], [trend, 0.15], [riskAdj, 0.20], [stability, 0.15], [hit, 0.20]];
    const valid = parts.filter(([v]) => v != null) as [number, number][];
    if (valid.length < 3) return null;
    const wsum = valid.reduce((s, [, w]) => s + w, 0);
    return valid.reduce((s, [v, w]) => s + v * w, 0) / wsum;
  };
  for (const r of [...universeRows, ...holdRows]) r.quantRaw = compose(r.m);
  const sortedRaw = universeRows.map((r) => r.quantRaw).filter((v): v is number => v != null).sort((a, b) => a - b);
  for (const r of [...universeRows, ...holdRows]) {
    r.quant = r.quantRaw != null ? percentile(r.quantRaw, sortedRaw) : null;
    r.final = r.quant;
  }

  // 5) ファンダメンタル: 全ての個別株に付与する（一部にだけ付けると、付いた銘柄の総合スコアだけが下がり、
  //    付かなかった銘柄が定量スコアのみで上位を占める不公平な順位になるため）
  const shortlist = new Set<Row>(universeRows.filter((r) => r.item.kind === "stock"));
  for (const r of holdRows) if (r.item.kind === "stock") shortlist.add(r);
  const short = [...shortlist];
  let fundOk = 0;
  const fres = await pool(short, 6, (r) => fetchFundamentals(r.item.ticker));
  short.forEach((r, i) => { r.fund = fres[i]; if (fres[i]) fundOk++; });

  // ファンダメンタルスコア（ショートリスト内のパーセンタイルの平均）
  const pctIn = (vals: (number | null)[], v: number | null, higherBetter: boolean): number | null => {
    if (v == null) return null;
    const s = vals.filter((x): x is number => x != null).sort((a, b) => a - b);
    if (s.length < 5) return null;
    const p = percentile(v, s);
    return higherBetter ? p : 100 - p;
  };
  const F = short.map((r) => r.fund);
  const fv = (f: (x: Fundamentals) => number | null) => F.map((x) => (x ? f(x) : null));
  const cap = (v: number | null, lo: number, hi: number) => (v == null ? null : Math.max(lo, Math.min(hi, v)));
  const series = {
    growth: fv((x) => cap(x.epsGrowthNext, -1, 1.5)),
    rev: fv((x) => cap(x.epsRevision90, -0.5, 0.5)),
    roe: fv((x) => cap(x.roe, -0.2, 0.6)),
    opm: fv((x) => x.opMargin),
    pe: fv((x) => (x.fwdPE != null && x.fwdPE > 0 && x.fwdPE < 200 ? x.fwdPE : null)),
    peg: fv((x) => (x.peg != null && x.peg > 0 && x.peg < 10 ? x.peg : null)),
    up: fv((x) => cap(x.upside, -0.5, 0.6)),
    rec: fv((x) => x.recMean),
  };
  short.forEach((r) => {
    const f = r.fund;
    if (!f) return;
    const parts = [
      pctIn(series.growth, cap(f.epsGrowthNext, -1, 1.5), true),
      pctIn(series.rev, cap(f.epsRevision90, -0.5, 0.5), true),
      avg([pctIn(series.roe, cap(f.roe, -0.2, 0.6), true), pctIn(series.opm, f.opMargin, true)]),
      avg([pctIn(series.pe, f.fwdPE != null && f.fwdPE > 0 && f.fwdPE < 200 ? f.fwdPE : null, false), pctIn(series.peg, f.peg != null && f.peg > 0 && f.peg < 10 ? f.peg : null, false)]),
      avg([pctIn(series.up, cap(f.upside, -0.5, 0.6), true), pctIn(series.rec, f.recMean, false)]),
    ];
    const valid = parts.filter((v): v is number => v != null);
    if (valid.length >= 3) {
      r.fundScore = mean(valid);
      r.final = r.quant != null ? 0.55 * r.quant + 0.45 * r.fundScore : r.fundScore;
    }
  });

  // 6) 出力
  const rankStocks = universeRows
    .filter((r) => r.item.kind === "stock" && r.final != null)
    .sort((a, b) => (b.final ?? 0) - (a.final ?? 0));
  const topStocks = rankStocks.slice(0, 14);
  const etfRows = universeRows.filter((r) => r.item.kind !== "stock" && r.final != null).sort((a, b) => (b.final ?? 0) - (a.final ?? 0));
  const groups: [string, (r: Row) => boolean][] = [
    ["債券・コモディティ", (r) => r.item.kind === "asset_etf" && ["債券", "コモディティ"].includes(r.item.sector)],
    ["地域株式（米国以外）", (r) => r.item.sector === "地域株式"],
    ["セクター・テーマ・スタイル", (r) => r.item.kind === "sector_etf" || r.item.kind === "style_etf"],
  ];
  const etfLines: string[] = [];
  for (const [label, pred] of groups) {
    const rows = etfRows.filter(pred).slice(0, 4);
    if (rows.length) etfLines.push(`#### ${label}（上位${rows.length}）`, ...rows.map((r, i) => rowLine(r, i + 1)));
  }

  // セクター別の強弱（個別株の総合スコア平均）
  const secAgg = new Map<string, number[]>();
  for (const r of rankStocks) secAgg.set(r.item.sector, [...(secAgg.get(r.item.sector) ?? []), r.final ?? 0]);
  const secLine = [...secAgg.entries()]
    .map(([s, v]) => [s, mean(v)] as const)
    .sort((a, b) => b[1] - a[1])
    .map(([s, v]) => `${s} ${v.toFixed(0)}`)
    .join(" / ");

  const holdLines = holdRows.map((r) => rowLine(r));
  const pfNote = pfOk && pfVol != null ? `現在の保有ポートフォリオの年率ボラ ${(pfVol * Math.sqrt(252) * 100).toFixed(1)}%（直近1年・現金を含む総資産ベース）` : "保有ポートフォリオの相関は算出できず";

  const text = `
## 候補スクリーニング（保有の有無に関わらず同じ土俵で比較。母集団 ${universeRows.length}銘柄・ETF）
【手法】3年分の日足から、モメンタム・トレンド・ボラ・最大下落・リスク調整後リターン（シャープ）・過去の勝率を算出し、母集団内のパーセンタイル（0-100）にした「定量」スコアを作成。各セクター上位の個別株にはファンダメンタル（予想PER・成長・利益率・目標株価余力・EPS予想の修正・決算日）を付け、「ファンダ」スコアと合成して「総合」（定量55%＋ファンダ45%）を出している。
【読み方の注意】スコアは今回の母集団の中での相対順位で、絶対評価でも将来の保証でもない。勝率・期待値は過去3年の63営業日窓（重複あり）の統計で、期間が短く、母集団が現存する大型株中心のため生存者バイアスがある。ファンダは目標株価・推奨などアナリスト予想に依存する。${fundOk < short.length ? `（ファンダ取得 ${fundOk}/${short.length}。未取得の銘柄は定量のみ）` : ""}
【前提】リスクフリー金利 ${(rf * 100).toFixed(2)}%。${pfNote}。「3%投入でPFボラ」は、現金から総資産の3%をその銘柄に投入した場合の変化（正は分散効果が小さくリスクが増える、負はポートフォリオのボラを下げる）。

### セクター別の強弱（各セクター個別株の総合スコア平均）
${secLine}

### 個別株ランキング（総合スコア上位${topStocks.length}・セクター横断）
${topStocks.map((r, i) => rowLine(r, i + 1)).join("\n")}

### ETF・資産クラス・地域・スタイル
${etfLines.join("\n")}

### 現在の保有銘柄（同じ指標・比較用）
${holdLines.join("\n")}`;

  return { text, ok: true, note: `候補${universeRows.length}件、ファンダ取得${fundOk}/${short.length}` };
}
