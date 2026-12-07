import { NextResponse } from "next/server";
import { and, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { products } from "@/db/schema";
import { ApiError, boundedInt, clientIp, jsonError, rateLimit, readJson } from "@/lib/api-helpers";
import { applyDiscountCode, effectiveCents } from "@/lib/pricing";
import { loadStorefront } from "@/lib/shop";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ slug: string }> };

/** POST { code, items } — preview a discount code against the cart (prices from the database). */
export async function POST(request: Request, { params }: Params) {
  try {
    const shop = await loadStorefront((await params).slug);
    if (!shop || !shop.shopEnabled) throw new ApiError("Not found.", 404, "not_found");
    await rateLimit(`shop:code:${clientIp(request)}`, 30, 10 * 60_000);
    const body = await readJson<{ code?: string; items?: Array<{ productId?: number; quantity?: number }> }>(request);
    const wanted = new Map<number, number>();
    for (const item of (body.items ?? []).slice(0, 30)) {
      const id = boundedInt(item.productId);
      const qty = boundedInt(item.quantity, { max: 100 });
      if (id && qty) wanted.set(id, qty);
    }
    const rows = wanted.size
      ? await db
          .select({ id: products.id, priceCents: products.priceCents, salePriceCents: products.salePriceCents, saleEndsAt: products.saleEndsAt })
          .from(products)
          .where(and(eq(products.organizationId, shop.org.id), eq(products.shopPublished, true), inArray(products.id, [...wanted.keys()])))
      : [];
    const subtotal = rows.reduce((sum, p) => sum + wanted.get(p.id)! * effectiveCents(p.priceCents, p.salePriceCents, p.saleEndsAt), 0);
    const discount = await applyDiscountCode(db, shop.org.id, body.code, "shop", subtotal);
    if (!discount) throw new ApiError("Enter a code.", 422, "invalid_code");
    return NextResponse.json(discount);
  } catch (error) {
    return jsonError(error);
  }
}
