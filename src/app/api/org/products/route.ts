import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { organizations } from "@/db/schema";
import { ApiError, auth, jsonError, logActivity, readJson, requireOrg } from "@/lib/api-helpers";
import { PRODUCTS, parseProducts, serializeProducts } from "@/lib/access";

export const dynamic = "force-dynamic";

/** PATCH { products: ["sales","logistics","shop"] } — the owner chooses which Itekadeck products the company uses. */
export async function PATCH(request: Request) {
  try {
    const session = await auth();
    const scope = requireOrg(session, { write: true });
    if (!scope.isOrgOwner && !scope.isPlatformOwner) throw new ApiError("Only the owner can change the company's products.", 403, "forbidden");
    const body = await readJson<{ products?: unknown[] }>(request);
    const chosen = parseProducts((Array.isArray(body.products) ? body.products : []).map(String).join(","));
    if (!chosen.length) throw new ApiError("Keep at least one product.", 422, "validation");
    const value = serializeProducts(chosen);
    await db.update(organizations).set({ products: value }).where(eq(organizations.id, scope.orgId));
    await logActivity(scope.orgId, session.user.id, session.user.name, "updated", "organisation", `Products: ${chosen.map((p) => PRODUCTS[p].name).join(", ")}`);
    return NextResponse.json({ products: chosen });
  } catch (error) {
    return jsonError(error);
  }
}
