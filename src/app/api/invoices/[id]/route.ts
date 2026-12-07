import { NextResponse } from "next/server";
import { ApiError, auth, jsonError, logActivity, optionalString, parseId, parseMoney, readJson, requireManager } from "@/lib/api-helpers";
import { publicInvoice, refundInvoice, rejectRefund } from "@/lib/invoicing";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/** POST { action: "refund", note?, amount? } | { action: "reject", note? } — owners and admins only. */
export async function POST(request: Request, { params }: Params) {
  try {
    const session = await auth();
    const { orgId } = requireManager(session);
    const id = parseId((await params).id, "invoice id");
    const body = await readJson<{ action?: string; note?: unknown; amount?: unknown }>(request);
    const note = optionalString(body.note, 1000);
    if (body.action === "refund") {
      const amountCents = body.amount === undefined || body.amount === null || body.amount === "" ? null : parseMoney(body.amount);
      const invoice = await refundInvoice(orgId, id, { id: session.user.id, name: session.user.name }, { note, amountCents });
      await logActivity(orgId, session.user.id, session.user.name, "updated", "invoice", `Refunded ${invoice.number} — invoice declined`);
      return NextResponse.json({ invoice: publicInvoice(invoice) });
    }
    if (body.action === "reject") {
      const invoice = await rejectRefund(orgId, id, note);
      await logActivity(orgId, session.user.id, session.user.name, "updated", "invoice", `Turned down the refund request on ${invoice.number}`);
      return NextResponse.json({ invoice: publicInvoice(invoice) });
    }
    throw new ApiError("Unknown action.", 400, "bad_request");
  } catch (error) {
    return jsonError(error);
  }
}
