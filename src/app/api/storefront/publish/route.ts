import { NextResponse } from "next/server";
import { and, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { products, vehicles } from "@/db/schema";
import { ApiError, auth, jsonError, readJson, requirePermission } from "@/lib/api-helpers";

export const dynamic = "force-dynamic";

/** POST { kind: "product"|"vehicle", ids: number[], published: boolean } — choose what the public sees. */
export async function POST(request: Request) {
  try {
    const session = await auth();
    const { orgId } = requirePermission(session, "shop.manage");
    const body = await readJson<{ kind?: string; ids?: unknown[]; published?: boolean }>(request);
    const ids = (Array.isArray(body.ids) ? body.ids : [])
      .map((v) => Number(v))
      .filter((v) => Number.isInteger(v) && v > 0)
      .slice(0, 1000);
    if (!ids.length) throw new ApiError("Nothing selected.", 422, "validation");
    const published = Boolean(body.published);
    if (body.kind === "vehicle") {
      await db.update(vehicles).set({ shopPublished: published }).where(and(eq(vehicles.organizationId, orgId), inArray(vehicles.id, ids)));
    } else {
      await db.update(products).set({ shopPublished: published }).where(and(eq(products.organizationId, orgId), inArray(products.id, ids)));
    }
    return NextResponse.json({ ok: true, ids, published });
  } catch (error) {
    return jsonError(error);
  }
}
