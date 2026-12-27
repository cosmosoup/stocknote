// ポートフォリオ保有銘柄
export interface PortfolioItem {
  id?: number;
  ticker: string;       // 'VT', '6758', 'GC=F' etc.
  shares: number;       // 保有口数
  cost_price: number;   // 取得単価（現地通貨）
  cost_rate: number | null; // 取得時USD/JPYレート（US株のみ、日本株はnull）
  hypothesis?: string;  // 投資仮説（任意）
}

// 銘柄ごとの評価データ（計算済み）
export interface PortfolioEval extends PortfolioItem {
  current_price: number;     // 現在値（現地通貨）
  change_pct: number;        // 前日比%
  current_price_jpy: number; // 現在値（円換算）
  cost_jpy: number;          // 取得コスト（円換算）
  gain_jpy: number;          // 含損益（円）
  gain_pct: number;          // 含損益%（通算）
  weight: number;            // ポートフォリオ構成比%
  is_jpy: boolean;           // 日本株フラグ
  sector?: string;           // セクター（日本語）
  price_stale?: boolean;     // 価格取得失敗（取得単価で代用中）→ 含損益%は信頼できない
  split_suspected?: boolean; // 含損益%が異常値（株式分割/併合等でコストデータがずれている可能性）
  week52_high?: number;      // 52週高値（現地通貨）
  week52_low?: number;       // 52週安値（現地通貨）
  trend?: TrendStats;        // 中期トレンド指標（レポート生成時のみ取得）
}

// 中長期トレンド指標（現地通貨ベース・日足終値から算出）
export interface TrendStats {
  ret_1w: number | null;       // 約1週間(5営業日)騰落率%
  ret_1m: number | null;       // 約1か月(21営業日)
  ret_3m: number | null;       // 約3か月(63営業日)
  ret_6m: number | null;       // 約6か月(126営業日)
  ret_1y: number | null;       // 約1年(取得できた最古の終値から)
  vs_ma50: number | null;      // 50日移動平均からの乖離%
  vs_ma200: number | null;     // 200日移動平均からの乖離%（データ不足ならnull）
  dd_from_high: number | null; // 直近1年高値からの下落率%（0以下）
  bars: number;                // 算出に使えた日足本数
  high_1y: number;             // 直近1年の終値ベース高値（分割補正後）
  low_1y: number;              // 直近1年の終値ベース安値（分割補正後）
  split_adjusted?: boolean;    // 株式分割・併合を検知して価格を補正済み
}

// 米国セクターETFの前日比（セクターヒートマップ用）
export interface SectorHeat {
  ticker: string;      // 'XLK' 等
  sector: string;      // 日本語セクター名
  change_pct: number;  // 前日比%
  trend?: TrendStats;  // 中期トレンド（レポート生成時のみ）
}

// 市場データ
export interface MarketData {
  usdjpy: number;           // USD/JPY
  sp500: number;            // S&P500
  sp500_chg: number;        // S&P500前日比%
  sp500_data_date?: string; // S&P500データの米国時間日付（例: "4/30"）
  nasdaq: number;           // NASDAQ
  nasdaq_chg: number;       // NASDAQ前日比%
  vix: number;              // VIX
  tnx: number;              // 米10年金利%
  gold: number;             // Gold価格（USD/oz）
  gold_chg: number;         // Gold前日比%
  oil: number;              // WTI原油（USD/barrel）
  oil_chg: number;          // WTI前日比%
  brent: number;            // Brent原油（USD/barrel）
  brent_chg: number;        // Brent前日比%
  dxy: number;              // ドル指数（DXY）
  fear_greed: number;       // Fear & Greed Index
  sector_heatmap?: SectorHeat[]; // 米国セクターETF前日比一覧
  trends?: Record<string, TrendStats>; // 指数・為替・商品の中期トレンド（sp500, nasdaq, vix, tnx, usdjpy, gold, oil）
  portfolio: PortfolioEval[];
  cash_jpy: number;         // キャッシュ残高（円）
  total_jpy: number;        // 株式評価額（万円、キャッシュ除く）
  total_cost_jpy: number;   // 合計取得コスト（万円）
  daily_gain_jpy: number;   // 本日損益（万円）
  daily_pct: number;        // 本日損益%
  total_gain_jpy: number;   // 通算含損益（万円）
  total_pct: number;        // 通算損益%
  generated_at: string;     // 生成日時（ISO文字列）
}

// 週間予測（月曜に作成、金曜終値で答え合わせ）
export interface WeekPick {
  ticker: string;
  direction: "up" | "down";
  confidence: number;      // ★1〜5
  rationale: string;
  risk: string;
  baseline: number;        // 基準値（前週末の終値）
  baseline_date: string;
  result?: { close: number; close_date: string; return_pct: number; hit: boolean; review?: string };
}

export interface WeekRecord {
  week: string;            // 週の月曜日 YYYY-MM-DD
  created_at: string;
  late?: boolean;          // 週の途中で作成（基準値は作成時点）
  market_view: string;
  picks: WeekPick[];
  graded_at?: string;
  lesson?: string;
  tier?: AiTier;           // 予測を作ったAI
}

export interface WeekStats {
  total: number;
  hit: number;
  byStars: { stars: number; total: number; hit: number }[];
}

// 使うAIの設定（light=Sonnet / deep=Opus）
export type AiTier = "light" | "deep";
export type AiKind = "daily" | "weekly" | "annual";
export type AiMode = Record<AiKind, AiTier> & { boost_until: string | null };

// 年間総括
export interface AnnualStats {
  year: number;
  from: string;
  to: string;
  sessions: number;
  port_return: number;
  sp_return: number;
  max_dd: number;
  sp_max_dd: number;
  vol: number;
  sp_vol: number;
  beta: number;
  win_rate: number;
  series: { date: string; port: number; sp: number; dd: number }[];
  daily: { date: string; pct: number }[];
  monthly: { month: string; port: number; sp: number; vix: number; tnx: number; usdjpy: number; oil: number; gold: number }[];
  contributions: { ticker: string; points: number; days: number }[];
  allocation: { month: string; weights: Record<string, number>; cash: number }[];
  changes: { month: string; added: string[]; removed: string[] }[];
  assets: { date: string; total_jpy: number; stocks_jpy: number; trust_jpy: number; btc_jpy: number; cash_jpy: number; free_cash_jpy: number }[];
  best: { date: string; pct: number; sp: number }[];
  worst: { date: string; pct: number; sp: number }[];
  predictions: WeekStats & { weeks: { week: string; total: number; hit: number }[] };
}

export interface AnnualReport {
  year: number;
  generated_at: string;
  partial: boolean;
  stats: AnnualStats;
  analysis_md: string;
  tier?: AiTier;           // 振り返りを書いたAI
}

// ニュース記事
export interface NewsItem {
  title: string;
  summary: string;
  source: string;
  pubDate?: string;
  link?: string;         // 元記事URL
  title_ja?: string;     // 日本語タイトル（翻訳済み・キャッシュ利用）
  summary_ja?: string;   // 日本語要約（翻訳済み・キャッシュ利用）
}

// チャートURL群
export interface Charts {
  alloc: string;    // 構成比横棒
  bar: string;      // 銘柄別損益横棒
  compare: string;  // ポートフォリオ vs S&P500 + ドローダウン
  sector: string;   // セクター別配分
  compareStats?: {
    portPct: number;   // 期間中のポートフォリオ累積リターン%
    sp500Pct: number;  // 期間中のS&P500累積リターン%
    startDate: string; // 比較開始日
    days: number;      // 日数
  };
}

// 過去ログ（Report_Log相当）
export interface ReportLog {
  id: number;
  created_at: string;
  daily_pct: number;
  total_pct: number;
  total_jpy: number;
  market_data: MarketData | null;
  report_html: string | null;
}

// 歴史データ（グラフ用）
export interface HistoryPoint {
  date: string;
  total_pct: number;
  total_jpy: number;
  daily_pct: number;    // 日次損益%（現地通貨建て）
  sp500_chg: number;    // S&P500日次%（USD、market_dataから取得）
  usdjpy?: number;      // USD/JPYレート（市場データから取得）
}

// その他資産設定（手動入力）
export interface OtherAssets {
  trust_jpy: number;     // 投資信託評価額（円）
  btc_amount: number;    // BTC保有量
  free_cash_jpy: number; // フリーキャッシュ（円）
}

// 総資産スナップショット（日次記録）
export interface AssetSnapshot {
  date: string;
  stocks_jpy: number;    // 株式評価額（円）
  trust_jpy: number;     // 投資信託（円）
  btc_jpy: number;       // BTC評価額（円）
  cash_jpy: number;      // ポートフォリオキャッシュ（円）
  free_cash_jpy: number; // フリーキャッシュ（円）
  total_jpy: number;     // 合計（円）
}
