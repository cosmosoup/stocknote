import { NextRequest, NextResponse } from "next/server";
import { getAiMode, saveAiMode, isTier } from "@/lib/aiMode";

export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json(await getAiMode());
}

export async function PUT(request: NextRequest) {
  const b = (await request.json()) as Record<string, unknown>;
  const until = b.boost_until;
  if (!isTier(b.daily) || !isTier(b.weekly) || !isTier(b.annual) || !(until === null || (typeof until === "string" && /^\d{4}-\d{2}-\d{2}$/.test(until)))) {
    return NextResponse.json({ error: "invalid settings" }, { status: 400 });
  }
  try {
    await saveAiMode({ daily: b.daily, weekly: b.weekly, annual: b.annual, boost_until: until });
    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "Unknown error" }, { status: 500 });
  }
}
