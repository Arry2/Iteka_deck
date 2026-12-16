import { NextResponse } from "next/server";
import { ApiError, clientIp, jsonError, rateLimit, readJson } from "@/lib/api-helpers";
import { verifyProofToken } from "@/lib/balances";
import { issueInvoice, publicInvoice } from "@/lib/invoicing";
import { loadStorefront } from "@/lib/shop";
import { cleanReference, findByReference } from "@/lib/tracking";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ slug: string }> };

/**
 * POST { ref, t } — a customer without an account confirms they received the
 * order (or returned the vehicle) from their private tracking link, and gets the invoice.
 */
export async function POST(request: Request, { params }: Params) {
  try {
    const shop = await loadStorefront((await params).slug);
    if (!shop) throw new ApiError("Not found.", 404, "not_found");
    await rateLimit(`shop:track-confirm:${clientIp(request)}`, 20, 15 * 60_000);
    const body = await readJson<Record<string, unknown>>(request);
    const ref = cleanReference(body.ref);
    const found = ref ? await findByReference(shop.org.id, ref) : null;
    if (!found || !verifyProofToken(shop.org.id, found.type, found.id, body.t)) {
      throw new ApiError("We couldn't find that order or booking.", 404, "not_found");
    }
    const { invoice, created } = await issueInvoice(shop.org.id, { type: found.type, id: found.id }, { kind: "guest" });
    return NextResponse.json({ invoice: publicInvoice(invoice) }, { status: created ? 201 : 200 });
  } catch (error) {
    return jsonError(error);
  }
}
