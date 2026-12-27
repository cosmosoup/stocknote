import { NextResponse } from "next/server";
import { listWeeks, weekStats, createWeek, gradeDueWeeks, targetWeek } from "@/lib/weekly";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function GET() {
  try {
    const weeks = await listWeeks();
    return NextResponse.json({ weeks, stats: weekStats(weeks), target_week: targetWeek() });
  } catch (err) {
    console.error(err);
    return NextResponse.json({ error: err instanceof Error ? err.message : "Unknown error" }, { status: 500 });
  }
}

/** 手動実行: 締まった週を採点し、対象週の予測がなければ作成する */
export async function POST() {
  try {
    await gradeDueWeeks();
    const week = targetWeek();
    if (!(await listWeeks(3)).some((w) => w.week === week)) await createWeek();
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error(err);
    return NextResponse.json({ error: err instanceof Error ? err.message : "Unknown error" }, { status: 500 });
  }
}
