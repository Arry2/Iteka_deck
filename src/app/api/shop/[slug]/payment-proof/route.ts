import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { bookings, sales } from "@/db/schema";
import { ApiError, clientIp, jsonError, optionalString, parseMoney, rateLimit, readJson } from "@/lib/api-helpers";
import { pickMethod, submitProof, verifyProofToken, type SourceType } from "@/lib/balances";
import { loadStorefront } from "@/lib/shop";
import { getShopper } from "@/lib/shop-auth";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ slug: string }> };

/**
 * POST — a customer says "I've paid": receipt photo and/or the pasted MoMo or
 * bank message, for one of their orders or hires. Staff check it before it
 * counts. Allowed for the signed-in owner of the order/hire, or a guest holding
 * the signed link from their confirmation screen.
 *
 * { kind: "order" | "booking", reference, token?, amount, method, transactionRef?, message?, photo? (data URL) }
 */
export async function POST(request: Request, { params }: Params) {
  try {
    const shop = await loadStorefront((await params).slug);
    if (!shop) throw new ApiError("Not found.", 404, "not_found");
    await rateLimit(`shop:proof:${clientIp(request)}`, 12, 60 * 60_000);
    const body = await readJson<Record<string, unknown>>(request, 2_200_000);
    const type: SourceType = body.kind === "booking" ? "booking" : "sale";
    const ref = String(body.reference ?? "").trim().toUpperCase().slice(0, 40);
    if (!ref) throw new ApiError("Which order or booking is this for?", 422, "validation");

    const orgId = shop.org.id;
    const table = type === "sale" ? sales : bookings;
    const [row] = await db
      .select({ id: table.id, shopCustomerId: table.shopCustomerId })
      .from(table)
      .where(and(eq(table.organizationId, orgId), eq(table.reference, ref)))
      .limit(1);
    const shopper = await getShopper(orgId);
    const ownsIt = Boolean(row && shopper && row.shopCustomerId === shopper.id);
    const hasLink = Boolean(row && verifyProofToken(orgId, type, row.id, body.token));
    // Same answer whether the reference doesn't exist or isn't yours.
    if (!row || (!ownsIt && !hasLink)) throw new ApiError("We couldn't find that order or booking for you.", 404, "not_found");

    const { proof } = await submitProof({
      orgId,
      type,
      id: row.id,
      shopCustomerId: shopper && ownsIt ? shopper.id : row.shopCustomerId,
      payerName: optionalString(body.payerName, 160) ?? shopper?.name ?? null,
      amountCents: parseMoney(body.amount),
      method: pickMethod(body.method, "mobile_money"),
      reference: optionalString(body.transactionRef, 80),
      message: optionalString(body.message, 2000),
      photo: typeof body.photo === "string" && body.photo ? body.photo : null,
    });
    return NextResponse.json({ ok: true, proof: { id: proof.id, status: proof.status, amountCents: proof.amountCents } }, { status: 201 });
  } catch (error) {
    return jsonError(error);
  }
}
