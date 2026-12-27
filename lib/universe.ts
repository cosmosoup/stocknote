/**
 * 候補スクリーニングの母集団。保有の有無に関わらず、同じ土俵で比較するための一覧。
 * - 個別株: 全11セクターの流動性の高い主要銘柄（セクター横断で比較するため各セクターに偏りなく配置）
 * - セクター・テーマETF: セクター単位で傾斜をかけたい場合の手段
 * - 資産クラス・地域ETF: 債券・金・商品・海外株など、株式以外／米国以外への資産配分の選択肢
 * - スタイルETF: 大型成長・小型・低ボラ・クオリティ・モメンタム・配当
 * 注意: 固定の一覧であり、全市場の網羅ではない（現存する大型株中心のため、過去統計には生存者バイアスがある）。
 *       銘柄の追加・削除はこのファイルを編集する。
 */

export type UniverseKind = "stock" | "sector_etf" | "asset_etf" | "style_etf";

export interface UniverseItem {
  ticker: string;
  name: string;
  sector: string; // 日本語セクター名（ETFは種別）
  kind: UniverseKind;
}

const stock = (ticker: string, name: string, sector: string): UniverseItem => ({ ticker, name, sector, kind: "stock" });
const etf = (kind: Exclude<UniverseKind, "stock">) => (ticker: string, name: string, sector: string): UniverseItem => ({ ticker, name, sector, kind });
const sec = etf("sector_etf");
const asset = etf("asset_etf");
const style = etf("style_etf");

export const UNIVERSE: UniverseItem[] = [
  // ── テクノロジー ──
  stock("AAPL", "Apple", "テクノロジー"), stock("MSFT", "Microsoft", "テクノロジー"), stock("NVDA", "NVIDIA", "テクノロジー"),
  stock("AVGO", "Broadcom", "テクノロジー"), stock("AMD", "AMD", "テクノロジー"), stock("QCOM", "Qualcomm", "テクノロジー"),
  stock("TXN", "Texas Instruments", "テクノロジー"), stock("MU", "Micron", "テクノロジー"), stock("AMAT", "Applied Materials", "テクノロジー"),
  stock("LRCX", "Lam Research", "テクノロジー"), stock("KLAC", "KLA", "テクノロジー"), stock("TSM", "TSMC", "テクノロジー"),
  stock("ASML", "ASML", "テクノロジー"), stock("ORCL", "Oracle", "テクノロジー"), stock("CRM", "Salesforce", "テクノロジー"),
  stock("ADBE", "Adobe", "テクノロジー"), stock("NOW", "ServiceNow", "テクノロジー"), stock("PANW", "Palo Alto Networks", "テクノロジー"),
  stock("CRWD", "CrowdStrike", "テクノロジー"), stock("ANET", "Arista Networks", "テクノロジー"), stock("PLTR", "Palantir", "テクノロジー"),
  // ── 通信 ──
  stock("GOOGL", "Alphabet", "通信"), stock("META", "Meta", "通信"), stock("NFLX", "Netflix", "通信"),
  stock("DIS", "Disney", "通信"), stock("TMUS", "T-Mobile", "通信"),
  // ── 一般消費財 ──
  stock("AMZN", "Amazon", "一般消費財"), stock("TSLA", "Tesla", "一般消費財"), stock("HD", "Home Depot", "一般消費財"),
  stock("MCD", "McDonald's", "一般消費財"), stock("NKE", "Nike", "一般消費財"), stock("BKNG", "Booking", "一般消費財"),
  stock("TJX", "TJX", "一般消費財"), stock("SBUX", "Starbucks", "一般消費財"),
  // ── 生活必需品 ──
  stock("COST", "Costco", "生活必需品"), stock("WMT", "Walmart", "生活必需品"), stock("PG", "P&G", "生活必需品"),
  stock("KO", "Coca-Cola", "生活必需品"), stock("PEP", "PepsiCo", "生活必需品"), stock("PM", "Philip Morris", "生活必需品"),
  stock("MDLZ", "Mondelez", "生活必需品"),
  // ── ヘルスケア ──
  stock("LLY", "Eli Lilly", "ヘルスケア"), stock("UNH", "UnitedHealth", "ヘルスケア"), stock("JNJ", "Johnson & Johnson", "ヘルスケア"),
  stock("ABBV", "AbbVie", "ヘルスケア"), stock("MRK", "Merck", "ヘルスケア"), stock("PFE", "Pfizer", "ヘルスケア"),
  stock("AMGN", "Amgen", "ヘルスケア"), stock("VRTX", "Vertex", "ヘルスケア"), stock("REGN", "Regeneron", "ヘルスケア"),
  stock("ISRG", "Intuitive Surgical", "ヘルスケア"), stock("TMO", "Thermo Fisher", "ヘルスケア"), stock("ABT", "Abbott", "ヘルスケア"),
  stock("DHR", "Danaher", "ヘルスケア"),
  // ── 金融 ──
  stock("JPM", "JPMorgan", "金融"), stock("BAC", "Bank of America", "金融"), stock("WFC", "Wells Fargo", "金融"),
  stock("GS", "Goldman Sachs", "金融"), stock("MS", "Morgan Stanley", "金融"), stock("V", "Visa", "金融"),
  stock("MA", "Mastercard", "金融"), stock("BRK-B", "Berkshire Hathaway", "金融"), stock("AXP", "American Express", "金融"),
  stock("BLK", "BlackRock", "金融"), stock("SCHW", "Schwab", "金融"), stock("C", "Citigroup", "金融"),
  // ── 資本財 ──
  stock("CAT", "Caterpillar", "資本財"), stock("GE", "GE Aerospace", "資本財"), stock("RTX", "RTX", "資本財"),
  stock("LMT", "Lockheed Martin", "資本財"), stock("HON", "Honeywell", "資本財"), stock("UNP", "Union Pacific", "資本財"),
  stock("DE", "Deere", "資本財"), stock("BA", "Boeing", "資本財"), stock("ETN", "Eaton", "資本財"),
  stock("GEV", "GE Vernova", "資本財"), stock("WM", "Waste Management", "資本財"),
  // ── エネルギー ──
  stock("XOM", "Exxon Mobil", "エネルギー"), stock("CVX", "Chevron", "エネルギー"), stock("COP", "ConocoPhillips", "エネルギー"),
  stock("EOG", "EOG Resources", "エネルギー"), stock("SLB", "SLB", "エネルギー"), stock("OXY", "Occidental", "エネルギー"),
  // ── 素材 ──
  stock("LIN", "Linde", "素材"), stock("SHW", "Sherwin-Williams", "素材"), stock("FCX", "Freeport-McMoRan", "素材"),
  stock("NEM", "Newmont", "素材"), stock("APD", "Air Products", "素材"),
  // ── 公共事業 ──
  stock("NEE", "NextEra Energy", "公共事業"), stock("SO", "Southern Company", "公共事業"), stock("DUK", "Duke Energy", "公共事業"),
  stock("CEG", "Constellation Energy", "公共事業"), stock("VST", "Vistra", "公共事業"),
  // ── 不動産 ──
  stock("PLD", "Prologis", "不動産"), stock("AMT", "American Tower", "不動産"), stock("EQIX", "Equinix", "不動産"), stock("O", "Realty Income", "不動産"),

  // ── セクター・テーマETF ──
  sec("XLK", "テクノロジーSPDR", "セクターETF"), sec("XLF", "金融SPDR", "セクターETF"), sec("XLE", "エネルギーSPDR", "セクターETF"),
  sec("XLV", "ヘルスケアSPDR", "セクターETF"), sec("XLY", "一般消費財SPDR", "セクターETF"), sec("XLP", "生活必需品SPDR", "セクターETF"),
  sec("XLI", "資本財SPDR", "セクターETF"), sec("XLB", "素材SPDR", "セクターETF"), sec("XLRE", "不動産SPDR", "セクターETF"),
  sec("XLU", "公共事業SPDR", "セクターETF"), sec("XLC", "通信SPDR", "セクターETF"),
  sec("SMH", "半導体ETF", "テーマETF"), sec("XBI", "バイオテックETF", "テーマETF"), sec("ITA", "航空宇宙・防衛ETF", "テーマETF"),

  // ── 資産クラス・地域ETF（株式以外／米国以外への資産配分の選択肢）──
  asset("TLT", "米長期国債(20年超)", "債券"), asset("IEF", "米中期国債(7-10年)", "債券"), asset("SHY", "米短期国債(1-3年)", "債券"),
  asset("TIP", "米物価連動国債", "債券"), asset("HYG", "米ハイイールド債", "債券"), asset("LQD", "米投資適格社債", "債券"),
  asset("GLD", "金", "コモディティ"), asset("SLV", "銀", "コモディティ"), asset("DBC", "コモディティ広域", "コモディティ"),
  asset("EWJ", "日本株", "地域株式"), asset("VGK", "欧州株", "地域株式"), asset("EEM", "新興国株", "地域株式"), asset("INDA", "インド株", "地域株式"),

  // ── スタイル・ファクターETF ──
  style("QQQ", "NASDAQ100", "スタイル"), style("IWM", "米小型株", "スタイル"), style("USMV", "米低ボラティリティ", "スタイル"),
  style("QUAL", "米クオリティ", "スタイル"), style("MTUM", "米モメンタム", "スタイル"), style("VTV", "米バリュー", "スタイル"),
  style("SCHD", "米高配当", "スタイル"),
];

/** ベンチマーク（相対強度・β・勝率の基準） */
export const BENCHMARK = "SPY";
