import { NextResponse } from "next/server";
import { auth, jsonError, requireManager } from "@/lib/api-helpers";
import { buildReport, parsePeriod, reportCsv } from "@/lib/day-close";

export const dynamic = "force-dynamic";

/**
 * Month / quarter / year report. Owners and admins only.
 * ?period=month&year=2026&month=12 | period=quarter&quarter=4 | period=year — add &format=csv for Excel.
 */
export async function GET(request: Request) {
  try {
    const session = await auth();
    const { orgId } = requireManager(session, { write: false });
    const params = new URL(request.url).searchParams;
    const report = await buildReport(orgId, parsePeriod(params));
    if (params.get("format") === "csv") {
      const name = `itekadeck-report-${report.label.replace(/[^\w-]+/g, "-").toLowerCase()}.csv`;
      return new NextResponse("\uFEFF" + reportCsv(report, session.org.currency), {
        headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="${name}"`, "cache-control": "no-store" },
      });
    }
    return NextResponse.json({ report, currency: session.org.currency });
  } catch (error) {
    return jsonError(error);
  }
}
