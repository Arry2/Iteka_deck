import { NextResponse } from "next/server";
import { ApiError, clientIp, jsonError, rateLimit, readJson } from "@/lib/api-helpers";
import { verifyProofToken } from "@/lib/balances";
import { loadStorefront } from "@/lib/shop";
import { cleanReference, findByReference, phoneKey, trackView } from "@/lib/tracking";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ slug: string }> };

// One answer for "doesn't exist" and "not yours", so references can't be probed.
const NOT_FOUND = "We couldn't find an order or booking with those details. Check the reference and use the phone number you gave when ordering.";

/** GET ?ref&t — the private tracking link from the confirmation screen or email. */
export async function GET(request: Request, { params }: Params) {
  try {
    const shop = await loadStorefront((await params).slug);
    if (!shop) throw new ApiError("Not found.", 404, "not_found");
    await rateLimit(`shop:track:${clientIp(request)}`, 120, 10 * 60_000);
    const q = new URL(request.url).searchParams;
    const ref = cleanReference(q.get("ref"));
    const found = ref ? await findByReference(shop.org.id, ref) : null;
    if (!found || !verifyProofToken(shop.org.id, found.type, found.id, q.get("t"))) throw new ApiError(NOT_FOUND, 404, "not_found");
    const view = await trackView(shop.org.id, found.type, found.id);
    if (!view) throw new ApiError(NOT_FOUND, 404, "not_found");
    return NextResponse.json({ view });
  } catch (error) {
    return jsonError(error);
  }
}

/** POST { reference, phone } — look an order or hire up without the link. */
export async function POST(request: Request, { params }: Params) {
  try {
    const shop = await loadStorefront((await params).slug);
    if (!shop) throw new ApiError("Not found.", 404, "not_found");
    const ip = clientIp(request);
    await rateLimit(`shop:track-lookup:${ip}`, 10, 15 * 60_000);
    const body = await readJson<Record<string, unknown>>(request);
    const ref = cleanReference(body.reference);
    const phone = phoneKey(body.phone);
    if (!ref || !phone) throw new ApiError("Enter the reference and the phone number you used.", 422, "validation");
    // A reference that's being guessed at from many places gets slowed down too.
    await rateLimit(`shop:track-ref:${shop.org.id}:${ref}`, 8, 15 * 60_000);
    const found = await findByReference(shop.org.id, ref);
    if (!found || !found.phones.includes(phone)) throw new ApiError(NOT_FOUND, 404, "not_found");
    const view = await trackView(shop.org.id, found.type, found.id);
    if (!view) throw new ApiError(NOT_FOUND, 404, "not_found");
    return NextResponse.json({ view });
  } catch (error) {
    return jsonError(error);
  }
}
