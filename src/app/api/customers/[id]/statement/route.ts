import { NextResponse } from "next/server";
import { auth, jsonError, parseId, requireOrg } from "@/lib/api-helpers";
import { statement } from "@/lib/credit";

export const dynamic = "force-dynamic";
type Params = { params: Promise<{ id: string }> };

/** The customer's account: sales, hires, payments and refunds with a running balance. */
export async function GET(_request: Request, { params }: Params) {
  try {
    const session = await auth();
    const { orgId } = requireOrg(session, { write: false });
    const result = await statement(orgId, parseId((await params).id, "customer id"));
    return NextResponse.json({
      customer: { id: result.customer.id, name: result.customer.name, phone: result.customer.phone, email: result.customer.email, creditLimitCents: result.customer.creditLimitCents },
      lines: result.lines,
      owedCents: result.owedCents,
      aging: result.aging,
      openDebts: result.openDebts,
    });
  } catch (error) {
    return jsonError(error);
  }
}
