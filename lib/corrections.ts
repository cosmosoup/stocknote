import { getSupabase } from "./supabase";
import { adjustForSplits } from "./market";
import type { MarketData } from "@/types";

/**
 * 記録と記録の間の実際の値動きを日足終値から計算する（成績の連結に使う）。
 * - 旧実装の前日比は2営業日分だった（range=2d の chartPreviousClose を使っていた）
 * - 記録の抜けや同じ営業日の重複があっても、「前の記録時点→今の記録時点」の変化なら実際の騰落と一致する
 * report_log の元データは書き換えず、計算結果を settings の `chg_fix2` に保存して読み取り時に適用する。
 */
export interface ChangeFix {
  at: string;          // 計算に使った記録の created_at（再生成されたら再計算する）
  daily_pct: number;   // 株式部分の変化%
  sp500_chg: number;
  holdings: Record<string, number>;
}

const KEY = "chg_fix2";

interface Bar { closedAt: number; close: number }

async function bars(symbol: string): Promise<Bar[]> {
  const res = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=1d&range=2y`, {
    headers: { "User-Agent": "Mozilla/5.0" },
    signal: AbortSignal.timeout(20000),
    next: { revalidate: 0 },
  });
  if (!res.ok) return [];
  const json = (await res.json()) as {
    chart?: { result?: Array<{ meta?: { gmtoffset?: number }; timestamp?: number[]; indicators?: { quote?: Array<{ close?: (number | null)[] }> } }> | null };
  };
  const r = json.chart?.result?.[0];
  const offset = r?.meta?.gmtoffset ?? 0;
  const out: Bar[] = [];
  // 終値が確定する時刻(UTC): 日本株は06:30、米国は21:00
  const closeUtc = symbol.endsWith(".T") ? "06:30:00Z" : "21:00:00Z";
  (r?.timestamp ?? []).forEach((t, i) => {
    const close = r?.indicators?.quote?.[0]?.close?.[i];
    if (close) out.push({ closedAt: Date.parse(`${new Date((t + offset) * 1000).toISOString().slice(0, 10)}T${closeUtc}`), close });
  });
  const closes = out.map((b) => b.close);
  adjustForSplits(closes);
  return out.map((b, i) => ({ closedAt: b.closedAt, close: closes[i] }));
}

/** 時点 from から to までに確定した終値の変化%（from が無ければ前営業日比） */
function changeBetween(series: Bar[], from: number | null, to: number): number {
  const indexAt = (time: number) => {
    let i = series.length - 1;
    while (i >= 0 && series[i].closedAt > time) i--;
    return i;
  };
  const end = indexAt(to);
  const start = from === null ? end - 1 : indexAt(from);
  return end >= 0 && start >= 0 ? (series[end].close / series[start].close - 1) * 100 : 0;
}

let memo: Promise<Map<string, ChangeFix>> | null = null;

/** report_date → 補正値。未計算の記録があれば計算して保存する */
export function getChangeFixes(): Promise<Map<string, ChangeFix>> {
  memo ??= load().finally(() => { memo = null; });
  return memo;
}

async function load(): Promise<Map<string, ChangeFix>> {
  const db = getSupabase();
  const { data: stored } = await db.from("settings").select("value").eq("key", KEY).maybeSingle();
  const cache: Record<string, ChangeFix> = stored ? JSON.parse((stored as { value: string }).value) : {};

  const records: { report_date: string; created_at: string }[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db.from("report_log").select("report_date, created_at").order("report_date").range(from, from + 999);
    if (error || !data) break;
    records.push(...(data as typeof records));
    if (data.length < 1000) break;
  }
  const previousAt = new Map(records.map((r, i) => [r.report_date, i ? Date.parse(records[i - 1].created_at) : null]));
  const stale = records.filter((r) => cache[r.report_date]?.at !== r.created_at).map((r) => r.report_date);

  if (stale.length) {
    const rows: { report_date: string; created_at: string; market_data: MarketData | null }[] = [];
    for (let i = 0; i < stale.length; i += 100) {
      const { data } = await db.from("report_log").select("report_date, created_at, market_data").in("report_date", stale.slice(i, i + 100));
      rows.push(...((data ?? []) as typeof rows));
    }

    const symbolOf = (t: string) => (/^\d{4}$/.test(t) ? `${t}.T` : t === "BRKB" ? "BRK-B" : t);
    const symbols = [...new Set(["^GSPC", ...rows.flatMap((r) => (r.market_data?.portfolio ?? []).map((h) => symbolOf(h.ticker)))])];
    const series = new Map<string, Bar[]>();
    for (let i = 0; i < symbols.length; i += 8) {
      await Promise.all(symbols.slice(i, i + 8).map(async (s) => series.set(s, await bars(s).catch(() => []))));
    }
    const spx = series.get("^GSPC") ?? [];
    if (spx.length === 0) throw new Error("値動きの再計算に必要な価格を取得できませんでした");

    for (const r of rows) {
      const from = previousAt.get(r.report_date) ?? null;
      const to = Date.parse(r.created_at);
      const holdings: Record<string, number> = {};
      let value = 0, previous = 0;
      for (const h of r.market_data?.portfolio ?? []) {
        const v = (h.current_price_jpy ?? 0) * h.shares;
        const c = changeBetween(series.get(symbolOf(h.ticker)) ?? [], from, to);
        holdings[h.ticker] = c;
        value += v;
        previous += v / (1 + c / 100);
      }
      cache[r.report_date] = {
        at: r.created_at,
        daily_pct: previous > 0 ? (value / previous - 1) * 100 : 0,
        sp500_chg: changeBetween(spx, from, to),
        holdings,
      };
    }
    const { error } = await db.from("settings").upsert([{ key: KEY, value: JSON.stringify(cache) }], { onConflict: "key" });
    if (error) console.warn("再計算した値の保存に失敗:", error.message);
  }

  return new Map(Object.entries(cache));
}
