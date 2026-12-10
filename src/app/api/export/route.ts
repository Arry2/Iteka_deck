import { ApiError, assertModule, auth, jsonError, rateLimit, requireOrg, requirePermission } from "@/lib/api-helpers";
import { EXPORT_TYPES, loadExport, type ExportType } from "@/lib/export-data";
import { toCsv, toPdf, toXlsx } from "@/lib/export-files";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const FORMATS = {
  xlsx: { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", ext: "xlsx" },
  pdf: { type: "application/pdf", ext: "pdf" },
  csv: { type: "text/csv; charset=utf-8", ext: "csv" },
} as const;

/** GET /api/export?type=sales|products|customers|purchases|bookings&format=xlsx|pdf|csv → file download. */
export async function GET(request: Request) {
  try {
    const session = await auth();
    const q = new URL(request.url).searchParams;
    const type = (q.get("type") ?? "") as ExportType;
    const format = (q.get("format") ?? "csv") as keyof typeof FORMATS;
    if (!EXPORT_TYPES.includes(type)) throw new ApiError("Choose sales, products, customers, purchases or bookings.", 422, "validation");
    if (!(format in FORMATS)) throw new ApiError("Choose Excel, PDF or CSV.", 422, "validation");
    // Hires belong to Logistics; everything else to any member of the company.
    const { orgId } = type === "bookings" ? requirePermission(session, "bookings.write") : requireOrg(session);
    assertModule(session, "dataExport");
    await rateLimit(`export:${orgId}:${session.user.id}`, 30, 10 * 60_000);

    const table = await loadExport(orgId, type);
    const meta = {
      company: session.org.name,
      currency: session.org.currency,
      exportedBy: session.user.name,
      exportedAt: new Date(),
    };
    const body = format === "xlsx" ? await toXlsx(table, meta) : format === "pdf" ? await toPdf(table, meta) : toCsv(table);
    const filename = `${session.org.slug}-${type}-${new Date().toISOString().slice(0, 10)}.${FORMATS[format].ext}`;
    return new Response(new Uint8Array(body), {
      headers: {
        "Content-Type": FORMATS[format].type,
        "Content-Disposition": `attachment; filename="${filename.replace(/[^a-z0-9._-]/gi, "-")}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    return jsonError(error);
  }
}
