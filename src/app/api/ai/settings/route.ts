import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { settings } from "@/db/schema";
import { ApiError, auth, jsonError, logActivity, readJson, requireManager } from "@/lib/api-helpers";

export const dynamic = "force-dynamic";

/** PATCH { storefrontHelper: boolean } — show or hide the AI chat helper on the company's website. */
export async function PATCH(request: Request) {
  try {
    const session = await auth();
    const { orgId } = requireManager(session);
    const body = await readJson<{ storefrontHelper?: unknown }>(request);
    if (typeof body.storefrontHelper !== "boolean") throw new ApiError("Choose on or off.", 422, "validation");
    const [row] = await db.select({ id: settings.id }).from(settings).where(eq(settings.organizationId, orgId)).limit(1);
    if (!row) throw new ApiError("Save your company details in Settings first.", 409, "no_settings");
    await db.update(settings).set({ aiStorefrontHelper: body.storefrontHelper, updatedAt: new Date() }).where(eq(settings.id, row.id));
    await logActivity(orgId, session.user.id, session.user.name, "updated", "settings", `Website chat helper turned ${body.storefrontHelper ? "on" : "off"}`);
    return NextResponse.json({ storefrontHelper: body.storefrontHelper });
  } catch (error) {
    return jsonError(error);
  }
}
