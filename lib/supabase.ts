import "server-only";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { PortfolioItem, ReportLog, HistoryPoint, OtherAssets, AssetSnapshot } from "@/types";

// ビルド時に初期化されないようlazyパターンで実装
let _client: SupabaseClient | null = null;

export function getSupabase(): SupabaseClient {
  if (!_client) {
    const url = process.env.SUPABASE_URL;
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !key) {
      throw new Error("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set");
    }
    _client = createClient(url, key);
  }
  return _client;
}

/** ポートフォリオ全件取得 */
export async function loadPortfolio(): Promise<PortfolioItem[]> {
  const db = getSupabase();
  const { data, error } = await db
    .from("portfolio")
    .select("*")
    .order("id");
  if (error) throw new Error(`Supabase portfolio error: ${error.message}`);
  return data as PortfolioItem[];
}

/** レポートログを保存（同日JST内はupsertで最新を上書き） */
export async function saveReportLog(params: {
  daily_pct: number;
  total_pct: number;
  total_jpy: number;
  market_data: object;
  report_html: string;
}): Promise<void> {
  const db = getSupabase();
  // UTC+9でJST当日日付を算出
  const jstNow = new Date(Date.now() + 9 * 60 * 60 * 1000);
  const reportDate = jstNow.toISOString().slice(0, 10); // "YYYY-MM-DD"
  const { error } = await db
    .from("report_log")
    .upsert(
      [{ ...params, report_date: reportDate, created_at: new Date().toISOString() }],
      { onConflict: "report_date" }
    );
  if (error) throw new Error(`Supabase upsert error: ${error.message}`);
}

/** 最新レポートを1件取得 */
export async function getLatestReport(): Promise<ReportLog | null> {
  const db = getSupabase();
  const { data, error } = await db
    .from("report_log")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(1)
    .single();
  if (error) return null;
  return data as ReportLog;
}

/**
 * 過去ログ一覧（グラフ用）— 直近limit件を降順取得→時系列に戻す
 * report_date（JST日付・UNIQUE制約あり）をdateキーとして使用するため、
 * created_at（UTC）ベースだった旧実装で発生していた同日重複は原理的に発生しない
 */
export async function getHistoryData(limit = 30): Promise<HistoryPoint[]> {
  const db = getSupabase();
  const { data, error } = await db
    .from("report_log")
    .select("report_date, daily_pct, total_pct, total_jpy, market_data")
    .order("report_date", { ascending: false }) // 最新から取得して直近limit件を確実に得る
    .limit(limit);
  if (error) return [];
  const fixes = await (await import("./corrections")).getChangeFixes();
  // 時系列順（古い→新しい）に並び替えて返す
  return ([...(data as {
    report_date: string;
    daily_pct: number;
    total_pct: number;
    total_jpy: number;
    market_data: { sp500_chg?: number; usdjpy?: number } | null;
  }[])].reverse()).map((r) => ({
    date: r.report_date,
    daily_pct: fixes.get(r.report_date)?.daily_pct ?? r.daily_pct ?? 0,
    total_pct: r.total_pct,
    total_jpy: r.total_jpy,
    sp500_chg: fixes.get(r.report_date)?.sp500_chg ?? r.market_data?.sp500_chg ?? 0,
    usdjpy: r.market_data?.usdjpy,
  }));
}

/**
 * 過去ログ一覧（履歴ページ用）
 * limit 未指定なら全件取得。Supabaseは1リクエスト最大1000件のため、ページ分割して集める
 */
export async function getReportHistory(limit?: number): Promise<Omit<ReportLog, "report_html" | "market_data">[]> {
  const db = getSupabase();
  const PAGE = 1000;
  const rows: Omit<ReportLog, "report_html" | "market_data">[] = [];
  while (limit === undefined || rows.length < limit) {
    const { data, error } = await db
      .from("report_log")
      .select("id, report_date, created_at, daily_pct, total_pct, total_jpy")
      .order("created_at", { ascending: false })
      .range(rows.length, rows.length + PAGE - 1);
    if (error) return rows;
    const page = data as Omit<ReportLog, "report_html" | "market_data">[];
    rows.push(...page);
    if (page.length < PAGE) break;
  }
  const fixes = await (await import("./corrections")).getChangeFixes();
  const fixed = rows.map((r) => {
    const f = fixes.get((r as { report_date?: string }).report_date ?? "");
    return f ? { ...r, daily_pct: f.daily_pct } : r;
  });
  return limit === undefined ? fixed : fixed.slice(0, limit);
}

/** マクロ投資戦略を取得 */
export async function getMacroStrategy(): Promise<string> {
  const db = getSupabase();
  const { data, error } = await db
    .from("settings")
    .select("value")
    .eq("key", "macro_strategy")
    .single();
  if (error || !data) return "";
  return (data as { value: string }).value;
}

/**
 * ニュース翻訳キャッシュを取得（記事タイトルをキーにしたJPタイトル・要約のマップ）
 * settingsテーブルに1レコードのJSON Blobとして保存（新規テーブル追加を避けるため）
 */
export async function getNewsTranslationCache(): Promise<Record<string, { title_ja: string; summary_ja: string }>> {
  const db = getSupabase();
  const { data, error } = await db
    .from("settings")
    .select("value")
    .eq("key", "news_translation_cache")
    .single();
  if (error || !data) return {};
  try {
    return JSON.parse((data as { value: string }).value) as Record<string, { title_ja: string; summary_ja: string }>;
  } catch {
    return {};
  }
}

/** ニュース翻訳キャッシュを保存（直近300件のみ保持しJSONサイズを抑制） */
export async function saveNewsTranslationCache(
  cache: Record<string, { title_ja: string; summary_ja: string }>
): Promise<void> {
  const MAX_CACHE = 300;
  const entries = Object.entries(cache);
  const trimmed = entries.length > MAX_CACHE ? Object.fromEntries(entries.slice(-MAX_CACHE)) : cache;
  const db = getSupabase();
  const { error } = await db
    .from("settings")
    .upsert([{ key: "news_translation_cache", value: JSON.stringify(trimmed) }], { onConflict: "key" });
  if (error) throw new Error(`Supabase news_translation_cache error: ${error.message}`);
}

/** キャッシュ残高（円）を取得 */
export async function getCashJpy(): Promise<number> {
  const db = getSupabase();
  const { data, error } = await db
    .from("settings")
    .select("value")
    .eq("key", "cash_jpy")
    .single();
  if (error || !data) return 0;
  return parseInt((data as { value: string }).value, 10) || 0;
}

/** キャッシュ残高（円）を保存 */
export async function saveCashJpy(value: number): Promise<void> {
  const db = getSupabase();
  const { error } = await db
    .from("settings")
    .upsert([{ key: "cash_jpy", value: String(Math.max(0, value)) }], { onConflict: "key" });
  if (error) throw new Error(`Supabase cash_jpy error: ${error.message}`);
}

/** その他資産（投資信託・BTC保有量・フリーキャッシュ）を取得 */
export async function getOtherAssets(): Promise<OtherAssets> {
  const db = getSupabase();
  const { data } = await db
    .from("settings")
    .select("key, value")
    .in("key", ["trust_jpy", "btc_amount", "free_cash_jpy"]);
  const map = Object.fromEntries(
    ((data ?? []) as { key: string; value: string }[]).map((r) => [r.key, r.value])
  );
  return {
    trust_jpy: parseInt(map.trust_jpy ?? "0", 10) || 0,
    btc_amount: parseFloat(map.btc_amount ?? "0") || 0,
    free_cash_jpy: parseInt(map.free_cash_jpy ?? "0", 10) || 0,
  };
}

/** その他資産を保存 */
export async function saveOtherAssets(assets: Partial<OtherAssets>): Promise<void> {
  const db = getSupabase();
  const rows = (Object.entries(assets) as [string, number][]).map(([key, value]) => ({
    key,
    value: String(value),
  }));
  if (rows.length === 0) return;
  const { error } = await db.from("settings").upsert(rows, { onConflict: "key" });
  if (error) throw new Error(`Supabase other_assets error: ${error.message}`);
}

/** 総資産スナップショットを保存（同日JST内はupsert） */
export async function saveAssetSnapshot(params: {
  stocks_jpy: number;
  trust_jpy: number;
  btc_jpy: number;
  cash_jpy: number;
  free_cash_jpy: number;
}): Promise<void> {
  const db = getSupabase();
  const jstNow = new Date(Date.now() + 9 * 60 * 60 * 1000);
  const snapshotDate = jstNow.toISOString().slice(0, 10);
  const total_jpy =
    params.stocks_jpy + params.trust_jpy + params.btc_jpy +
    params.cash_jpy + params.free_cash_jpy;
  const { error } = await db
    .from("asset_snapshot")
    .upsert(
      [{ ...params, total_jpy, snapshot_date: snapshotDate, created_at: new Date().toISOString() }],
      { onConflict: "snapshot_date" }
    );
  if (error) throw new Error(`Supabase asset_snapshot error: ${error.message}`);
}

/** 総資産履歴を取得 */
export async function getAssetHistory(limit = 90): Promise<AssetSnapshot[]> {
  const db = getSupabase();
  const { data, error } = await db
    .from("asset_snapshot")
    .select("snapshot_date, stocks_jpy, trust_jpy, btc_jpy, cash_jpy, free_cash_jpy, total_jpy")
    .order("snapshot_date", { ascending: false })
    .limit(limit);
  if (error) return [];
  return ([...(data as (AssetSnapshot & { snapshot_date: string })[])])
    .reverse()
    .map((r) => ({ ...r, date: r.snapshot_date }));
}

/** マクロ投資戦略を保存（upsert） */
export async function saveMacroStrategy(value: string): Promise<void> {
  const db = getSupabase();
  const { error } = await db
    .from("settings")
    .upsert([{ key: "macro_strategy", value }], { onConflict: "key" });
  if (error) throw new Error(`Supabase settings error: ${error.message}`);
}

export interface ReportDetail {
  id: number;
  created_at: string;
  daily_pct: number;
  total_pct: number;
  total_jpy: number;
  report_html: string;
}

/** 特定レポートの全データ取得（IDで） */
export async function getReportById(id: number): Promise<ReportDetail | null> {
  const db = getSupabase();
  const { data, error } = await db
    .from("report_log")
    .select("id, created_at, daily_pct, total_pct, total_jpy, report_html")
    .eq("id", id)
    .single();
  if (error || !data) return null;
  return data as ReportDetail;
}

// ─── 月次レポート関数 ───────────────────────────────────────────

export interface MonthlyReportSummary {
  id: number;
  created_at: string;
  month: string;
  total_pct: number;
  total_jpy: number;
  monthly_pct: number;
}

export interface MonthlyReportDetail extends MonthlyReportSummary {
  report_html: string;
}

/** 月次レポートを保存（同月はupsertで上書き） */
export async function saveMonthlyReportLog(params: {
  month: string;
  total_pct: number;
  total_jpy: number;
  monthly_pct: number;
  report_html: string;
}): Promise<void> {
  const db = getSupabase();
  const { error } = await db
    .from("monthly_report_log")
    .upsert(
      [{ ...params, created_at: new Date().toISOString() }],
      { onConflict: "month" }
    );
  if (error) throw new Error(`Supabase monthly upsert error: ${error.message}`);
}

/** 最新の月次レポートを1件取得 */
export async function getLatestMonthlyReport(): Promise<MonthlyReportDetail | null> {
  const db = getSupabase();
  const { data, error } = await db
    .from("monthly_report_log")
    .select("*")
    .order("month", { ascending: false })
    .limit(1)
    .single();
  if (error || !data) return null;
  return data as MonthlyReportDetail;
}

/** 月次レポート一覧（一覧ページ用） */
export async function getMonthlyReportList(limit = 24): Promise<MonthlyReportSummary[]> {
  const db = getSupabase();
  const { data, error } = await db
    .from("monthly_report_log")
    .select("id, created_at, month, total_pct, total_jpy, monthly_pct")
    .order("month", { ascending: false })
    .limit(limit);
  if (error) return [];
  return data as MonthlyReportSummary[];
}

/** 指定IDの月次レポート全データを取得 */
export async function getMonthlyReportById(id: number): Promise<MonthlyReportDetail | null> {
  const db = getSupabase();
  const { data, error } = await db
    .from("monthly_report_log")
    .select("*")
    .eq("id", id)
    .single();
  if (error || !data) return null;
  return data as MonthlyReportDetail;
}
