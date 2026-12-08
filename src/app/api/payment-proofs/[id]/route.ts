import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { paymentProofs } from "@/db/schema";
import { ApiError, auth, jsonError, logActivity, optionalString, parseId, parseMoney, readJson, requirePermission } from "@/lib/api-helpers";
import { reviewProof } from "@/lib/balances";
import { formatMoney } from "@/lib/format";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/** PATCH { action: "approve" | "reject", amount?, note? } — check a customer's proof of payment. */
export async function PATCH(request: Request, { params }: Params) {
  try {
    const session = await auth();
    const id = parseId((await params).id, "proof id");
    const [proof] = await db
      .select({ sourceType: paymentProofs.sourceType, organizationId: paymentProofs.organizationId, amountCents: paymentProofs.amountCents })
      .from(paymentProofs)
      .where(and(eq(paymentProofs.id, id), eq(paymentProofs.organizationId, session.org?.id ?? -1)))
      .limit(1);
    if (!proof) throw new ApiError("Proof not found.", 404, "not_found");
    const { orgId } = requirePermission(session, proof.sourceType === "sale" ? "sales.write" : "bookings.write");
    const body = await readJson<Record<string, unknown>>(request);
    const action = body.action === "approve" ? "approve" : body.action === "reject" ? "reject" : null;
    if (!action) throw new ApiError("Approve or reject.", 422, "validation");
    const amountCents = body.amount === undefined || body.amount === "" ? undefined : parseMoney(body.amount);
    const result = await reviewProof(orgId, id, session.user.id, action, { amountCents, note: optionalString(body.note, 240) });
    await logActivity(
      orgId,
      session.user.id,
      session.user.name,
      "updated",
      proof.sourceType === "sale" ? "sale" : "booking",
      action === "approve"
        ? `Approved a payment proof (${formatMoney(amountCents ?? proof.amountCents, session.org.currency)})`
        : "Rejected a payment proof",
    );
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    return jsonError(error);
  }
}
