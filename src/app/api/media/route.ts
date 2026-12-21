import { NextResponse } from "next/server";
import { and, count, eq, min } from "drizzle-orm";
import { db } from "@/db";
import { media, products, settings, vehicles } from "@/db/schema";
import { insertReturning } from "@/db/crud";
import { ApiError, auth, boundedInt, jsonError, readJson, requirePermission } from "@/lib/api-helpers";
import { decodeDataUrl, MEDIA_LIMITS, mediaUrl, type MediaOwner } from "@/lib/media";
import type { Permission } from "@/lib/access";

export const dynamic = "force-dynamic";

// Payment receipts are only ever uploaded by customers (see the payment-proof route).
// Expense receipts are uploaded with the expense itself (see /api/expenses).
const PERMISSION: Record<Exclude<MediaOwner, "proof" | "expense">, Permission> = { product: "products.write", vehicle: "fleet.write", logo: "brand.manage" };

/** POST { ownerType, ownerId, dataUrl, width, height } — add a photo (already resized in the browser). */
export async function POST(request: Request) {
  try {
    const session = await auth();
    const body = await readJson<{ ownerType?: string; ownerId?: number; dataUrl?: string; width?: number; height?: number }>(request, 2_200_000);
    const ownerType = (["product", "vehicle", "logo"] as const).find((t) => t === body.ownerType);
    if (!ownerType) throw new ApiError("Unknown photo type.", 422, "validation");
    const { orgId } = requirePermission(session, PERMISSION[ownerType]);
    const ownerId = ownerType === "logo" ? 0 : boundedInt(body.ownerId);

    // The item must belong to this company.
    if (ownerType === "product") {
      const [row] = await db.select({ id: products.id }).from(products).where(and(eq(products.id, ownerId), eq(products.organizationId, orgId))).limit(1);
      if (!row) throw new ApiError("Product not found.", 404, "not_found");
    } else if (ownerType === "vehicle") {
      const [row] = await db.select({ id: vehicles.id }).from(vehicles).where(and(eq(vehicles.id, ownerId), eq(vehicles.organizationId, orgId))).limit(1);
      if (!row) throw new ApiError("Vehicle not found.", 404, "not_found");
    }

    const { buf, mime } = decodeDataUrl(body.dataUrl);
    const scope = and(eq(media.organizationId, orgId), eq(media.ownerType, ownerType), eq(media.ownerId, ownerId));
    if (ownerType === "logo") {
      await db.delete(media).where(scope); // one logo — replace it
    } else {
      const [used] = await db.select({ value: count() }).from(media).where(scope);
      if (Number(used?.value ?? 0) >= MEDIA_LIMITS[ownerType]) throw new ApiError(`Up to ${MEDIA_LIMITS[ownerType]} photos each.`, 409, "limit");
    }
    const [last] = await db.select({ value: min(media.sort) }).from(media).where(scope);
    const created = await insertReturning(media, {
      organizationId: orgId,
      ownerType,
      ownerId,
      mime,
      bytes: buf.length,
      width: body.width ? boundedInt(body.width, { max: 10000 }) : null,
      height: body.height ? boundedInt(body.height, { max: 10000 }) : null,
      sort: last?.value === null || last?.value === undefined ? 0 : 1000 + Number(last.value), // new photos go last
      data: buf.toString("base64"),
    });
    if (ownerType === "logo") {
      await db.update(settings).set({ logoMediaId: created.id }).where(eq(settings.organizationId, orgId));
    }
    return NextResponse.json({ media: { id: created.id, url: mediaUrl(created.id), width: created.width, height: created.height } }, { status: 201 });
  } catch (error) {
    return jsonError(error);
  }
}
