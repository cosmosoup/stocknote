import { NextRequest, NextResponse } from "next/server";

export const dynamic = "force-dynamic";
// Vercel Cron Jobから毎月1日 23:00 UTC (翌日08:00 JST) に呼ばれる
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

  // /api/monthly と同じ処理を内部呼び出し
  const { POST } = await import("@/app/api/monthly/route");

  // 1月の実行では、前年の年間総括も作成する
  const jst = new Date(Date.now() + 9 * 3600000);
  if (jst.getUTCMonth() === 0) {
    const { generateAnnualReport } = await import("@/lib/annual");
    const [monthly, annual] = await Promise.allSettled([POST(), generateAnnualReport(jst.getUTCFullYear() - 1)]);
    if (annual.status === "rejected") console.error("年間総括の生成に失敗:", annual.reason);
    if (monthly.status === "rejected") throw monthly.reason;
    return monthly.value;
  }
  return POST();
}
