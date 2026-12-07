import { NextResponse } from "next/server";
import { and, desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { invoices } from "@/db/schema";
import { ApiError, auth, jsonError, logActivity, readJson, requireOrg, requirePermission, toInt } from "@/lib/api-helpers";
import { issueInvoice, publicInvoice } from "@/lib/invoicing";

export const dynamic = "force-dynamic";

const STATUSES = ["issued", "refund_requested", "refunded"];

/** GET ?status= — this company's invoices. */
export async function GET(request: Request) {
  try {
    const session = await auth();
    const { orgId } = requireOrg(session);
    const status = new URL(request.url).searchParams.get("status");
    const where = status && STATUSES.includes(status) ? and(eq(invoices.organizationId, orgId), eq(invoices.status, status)) : eq(invoices.organizationId, orgId);
    const rows = await db.select().from(invoices).where(where).orderBy(desc(invoices.issuedAt)).limit(300);
    return NextResponse.json({ invoices: rows.map((r) => ({ ...publicInvoice(r), customerEmail: r.customerEmail })) });
  } catch (error) {
    return jsonError(error);
  }
}

/** POST { sourceType: "sale"|"booking", sourceId } — staff issue the invoice themselves. */
export async function POST(request: Request) {
  try {
    const session = await auth();
    const body = await readJson<{ sourceType?: string; sourceId?: unknown }>(request);
    if (body.sourceType !== "sale" && body.sourceType !== "booking") throw new ApiError("Choose an order or a booking.", 422, "validation");
    const { orgId } = requirePermission(session, body.sourceType === "sale" ? "sales.write" : "bookings.write");
    const { invoice, created } = await issueInvoice(orgId, { type: body.sourceType, id: toInt(body.sourceId, 0) }, { kind: "staff" });
    if (created) await logActivity(orgId, session.user.id, session.user.name, "created", "invoice", `Issued ${invoice.number}`);
    return NextResponse.json({ invoice: publicInvoice(invoice) }, { status: created ? 201 : 200 });
  } catch (error) {
    return jsonError(error);
  }
}
