import { getLatestReport } from "./supabase";
import { listWeeks, trackRecordText, targetWeek } from "./weekly";

/** 前回の売買判断と週間予測を、次のレポートに引き継ぐ（日ごとに理由なく結論が変わるのを防ぐ） */
export async function buildContinuityContext(): Promise<string> {
  const parts: string[] = [];
  try {
    const html = (await getLatestReport())?.report_html ?? "";
    const section = html.match(/<h2[^>]*>[^<]*(?:売買判断|アクション優先度)[\s\S]*?(?=<h2|<\/div>\s*<\/div>)/)?.[0];
    if (section) {
      const text = section.replace(/<\/(p|li|tr|h\d)>/g, "\n").replace(/<[^>]+>/g, " ").replace(/[ \t]+/g, " ").trim();
      parts.push(`## 前回の売買判断（参考。内容は事実ではなく前回の見解）\n${text.slice(0, 2500)}`);
    }
    const weeks = await listWeeks(12);
    const current = weeks.find((w) => w.week === targetWeek());
    if (current) {
      parts.push(`## 今週の週間予測\n${current.picks.map((p) => `- ${p.ticker}: ${p.direction === "up" ? "上昇" : "下落"} ★${p.confidence} / ${p.rationale}`).join("\n")}`);
    }
    parts.push(`## 週間予測の実績\n${trackRecordText(weeks)}`);
  } catch (err) {
    console.warn("前回情報の取得に失敗:", err);
  }
  return parts.join("\n\n");
}
