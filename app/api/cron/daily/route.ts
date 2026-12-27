import { NextRequest, NextResponse } from "next/server";

export const dynamic = "force-dynamic";
// Vercel Cron Jobから毎日 22:00 UTC (翌日07:00 JST) に呼ばれる
// レポート生成(2〜3分)と週間予測を並行実行するため300秒
export const maxDuration = 300;

export async function GET(request: NextRequest) {
  // CRON_SECRETで保護（必須 — 未設定の場合は500を返す）
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret) {
    return NextResponse.json({ error: "CRON_SECRET is not configured" }, { status: 500 });
  }
  const secret = request.headers.get("authorization");
  if (secret !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  // /api/report と同じ処理を内部呼び出し
  // （コード重複を避けるためRouteHandlerを直接importして再利用）
  const { POST } = await import("@/app/api/report/route");
  const { runWeeklyTick } = await import("@/lib/weekly");

  // 週間予測(月曜に作成・週末に採点)はレポートと独立して実行し、片方の失敗が他方に影響しないようにする
  const [report, weekly] = await Promise.allSettled([POST(), runWeeklyTick()]);
  if (weekly.status === "rejected") console.error("週間予測の処理に失敗:", weekly.reason);
  if (report.status === "rejected") throw report.reason;
  return report.value;
}
