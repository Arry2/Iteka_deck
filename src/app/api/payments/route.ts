import { NextResponse } from "next/server";
import { ApiError, auth, jsonError, logActivity, optionalString, parseMoney, readJson, requirePermission, toInt } from "@/lib/api-helpers";
import { paymentHistory, pickMethod, recordPayment, type SourceType } from "@/lib/balances";
import { formatMoney } from "@/lib/format";

export const dynamic = "force-dynamic";

const permissionFor = (type: SourceType) => (type === "sale" ? "sales.write" : "bookings.write");
const sourceType = (v: unknown): SourceType => {
  if (v === "sale" || v === "booking") return v;
  throw new ApiError("Say whether this is for an order or a booking.", 422, "validation");
};

/** GET ?sourceType=sale|booking&sourceId= — payments received for one order or hire. */
export async function GET(request: Request) {
  try {
    const session = await auth();
    const q = new URL(request.url).searchParams;
    const type = sourceType(q.get("sourceType"));
    const { orgId } = requirePermission(session, permissionFor(type));
    return NextResponse.json({ payments: await paymentHistory(orgId, type, toInt(q.get("sourceId"), 0)) });
  } catch (error) {
    return jsonError(error);
  }
}

/** POST { sourceType, sourceId, amount, method, reference, note } — staff record money received. */
export async function POST(request: Request) {
  try {
    const session = await auth();
    const body = await readJson<Record<string, unknown>>(request);
    const type = sourceType(body.sourceType);
    const { orgId } = requirePermission(session, permissionFor(type));
    const result = await recordPayment(orgId, type, toInt(body.sourceId, 0), parseMoney(body.amount), {
      method: pickMethod(body.method),
      reference: optionalString(body.reference, 80),
      note: optionalString(body.note, 200),
      recordedBy: session.user.id,
    });
    await logActivity(
      orgId,
      session.user.id,
      session.user.name,
      "updated",
      type === "sale" ? "sale" : "booking",
      `Payment of ${formatMoney(result.payment.amountCents, session.org.currency)} for ${result.src.reference}${result.balanceCents > 0 ? ` — ${formatMoney(result.balanceCents, session.org.currency)} still due` : " — paid in full"}`,
    );
    return NextResponse.json({ ok: true, paidCents: result.paidCents, balanceCents: result.balanceCents, state: result.state, payment: result.payment }, { status: 201 });
  } catch (error) {
    return jsonError(error);
  }
}
