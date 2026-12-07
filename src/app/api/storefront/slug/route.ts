import { NextResponse } from "next/server";
import { and, eq, ne } from "drizzle-orm";
import { db } from "@/db";
import { organizations } from "@/db/schema";
import { ApiError, auth, jsonError, logActivity, readJson, requirePermission } from "@/lib/api-helpers";

export const dynamic = "force-dynamic";

const RESERVED = new Set(["admin", "api", "app", "dashboard", "login", "register", "shop", "itekadeck", "support", "help", "www", "mail", "account", "settings", "invoice", "static", "assets"]);

/** PATCH { slug } — choose the website address: /shop/<slug>. */
export async function PATCH(request: Request) {
  try {
    const session = await auth();
    const { orgId } = requirePermission(session, "brand.manage");
    const body = await readJson<{ slug?: string }>(request);
    const slug = String(body.slug ?? "")
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, "-")
      .replace(/^-+|-+$/g, "");
    if (slug.length < 3 || slug.length > 60) throw new ApiError("Use 3–60 letters, numbers or dashes.", 422, "validation");
    if (RESERVED.has(slug)) throw new ApiError("That address is reserved. Try another.", 422, "validation");
    const [taken] = await db.select({ id: organizations.id }).from(organizations).where(and(eq(organizations.slug, slug), ne(organizations.id, orgId))).limit(1);
    if (taken) throw new ApiError("That address is already taken.", 409, "conflict");
    await db.update(organizations).set({ slug }).where(eq(organizations.id, orgId));
    await logActivity(orgId, session.user.id, session.user.name, "updated", "shop", `Website address → /shop/${slug}`);
    return NextResponse.json({ slug });
  } catch (error) {
    return jsonError(error);
  }
}
