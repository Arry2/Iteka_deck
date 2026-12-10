import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { settings } from "@/db/schema";
import { ApiError, assertModule, auth, jsonError, logActivity, optionalString, readJson, requirePermission } from "@/lib/api-helpers";

export const dynamic = "force-dynamic";

/** PATCH — switch the public shop / vehicle hire page on or off and set the tagline. */
export async function PATCH(request: Request) {
  try {
    const session = await auth();
    const { orgId } = requirePermission(session, "shop.manage");
    assertModule(session, "onlineShop");
    const body = await readJson<{
      shopEnabled?: boolean;
      rentalsEnabled?: boolean;
      shopTagline?: string;
      shopHeadline?: string;
      shopAbout?: string;
      shopPaymentInstructions?: string;
      brandColor?: string;
    }>(request);
    const changes: Partial<typeof settings.$inferInsert> = { updatedAt: new Date() };
    if (body.shopEnabled !== undefined) changes.shopEnabled = Boolean(body.shopEnabled);
    if (body.rentalsEnabled !== undefined) changes.rentalsEnabled = Boolean(body.rentalsEnabled);
    if (body.shopTagline !== undefined) changes.shopTagline = optionalString(body.shopTagline, 200);
    if (body.shopHeadline !== undefined) changes.shopHeadline = optionalString(body.shopHeadline, 120);
    if (body.shopAbout !== undefined) changes.shopAbout = optionalString(body.shopAbout, 2000);
    if (body.shopPaymentInstructions !== undefined) changes.shopPaymentInstructions = optionalString(body.shopPaymentInstructions, 1000);
    if (body.brandColor !== undefined) {
      if (body.brandColor && !/^#[0-9a-fA-F]{6}$/.test(body.brandColor)) throw new ApiError("Pick a colour like #0f766e.", 422, "validation");
      changes.brandColor = body.brandColor || null;
    }
    await db.update(settings).set(changes).where(eq(settings.organizationId, orgId));
    await logActivity(orgId, session.user.id, session.user.name, "updated", "shop", "Updated online shop settings");
    const [row] = await db.select().from(settings).where(eq(settings.organizationId, orgId)).limit(1);
    return NextResponse.json({
      shopEnabled: row?.shopEnabled,
      rentalsEnabled: row?.rentalsEnabled,
      shopTagline: row?.shopTagline,
      shopHeadline: row?.shopHeadline,
      shopAbout: row?.shopAbout,
      shopPaymentInstructions: row?.shopPaymentInstructions,
      brandColor: row?.brandColor,
    });
  } catch (error) {
    return jsonError(error);
  }
}
