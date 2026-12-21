import { NextResponse } from "next/server";
import { auth, jsonError, logActivity, optionalString, parseId, parseMoney, rateLimit, readJson, requirePermission, ApiError } from "@/lib/api-helpers";
import { pickMethod } from "@/lib/balances";
import { receiveFromCustomer } from "@/lib/credit";
import { formatMoney } from "@/lib/format";

export const dynamic = "force-dynamic";
type Params = { params: Promise<{ id: string }> };

/** A payment from a customer toward everything they owe, oldest debts first. */
export async function POST(request: Request, { params }: Params) {
  try {
    const session = await auth();
    const { orgId } = requirePermission(session, "customers.write");
    await rateLimit(`customer-pay:${orgId}:${session.user.id}`, 120, 60 * 60_000);
    const customerId = parseId((await params).id, "customer id");
    const body = await readJson<{ amount?: string | number; method?: string; reference?: string; note?: string }>(request);
    if (!/^\s*\d[\d,\s]*(\.\d{0,2})?\s*$/.test(String(body.amount ?? ""))) throw new ApiError("Enter the amount received.", 422, "validation");
    const amount = parseMoney(body.amount);
    if (amount <= 0) throw new ApiError("Enter the amount received (more than 0).", 422, "validation");
    const result = await receiveFromCustomer(orgId, customerId, amount, {
      method: pickMethod(body.method),
      reference: optionalString(body.reference, 80),
      note: optionalString(body.note, 200),
      recordedBy: session.user.id,
      currency: session.org.currency,
    });
    const money = (c: number) => formatMoney(c, session.org.currency);
    await logActivity(
      orgId,
      session.user.id,
      session.user.name,
      "received",
      "payment",
      `Received ${money(amount)} from customer #${customerId} for ${result.applied.map((a) => a.reference).join(", ")}; still owes ${money(result.owedAfterCents)}`,
    );
    return NextResponse.json({ ok: true, ...result }, { status: 201 });
  } catch (error) {
    return jsonError(error);
  }
}
