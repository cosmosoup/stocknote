import { NextRequest, NextResponse } from "next/server";
import { getAnnualReport, listAnnualYears, generateAnnualReport } from "@/lib/annual";
import { convertMdToHtml } from "@/lib/markdown";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const fail = (err: unknown) => {
  console.error(err);
  return NextResponse.json({ error: err instanceof Error ? err.message : "Unknown error" }, { status: 500 });
};

/** ?year=YYYY でその年の総括、指定なしで年の一覧 */
export async function GET(request: NextRequest) {
  try {
    const year = Number(request.nextUrl.searchParams.get("year"));
    if (!year) return NextResponse.json({ years: await listAnnualYears() });
    const report = await getAnnualReport(year);
    return NextResponse.json({ report, analysis_html: report ? convertMdToHtml(report.analysis_md) : "" });
  } catch (err) {
    return fail(err);
  }
}

export async function POST(request: NextRequest) {
  try {
    const { year, tier } = (await request.json()) as { year?: number; tier?: unknown };
    if (!year || !Number.isInteger(year) || year < 2000 || year > 2100) {
      return NextResponse.json({ error: "year is required" }, { status: 400 });
    }
    await generateAnnualReport(year, tier);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return fail(err);
  }
}
