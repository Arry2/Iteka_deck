import { NextResponse } from "next/server";
import { desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { products } from "@/db/schema";
import { insertReturning } from "@/db/crud";
import { assertWithinLimit, auth, jsonError, logActivity, readJson, requireOrg, requirePermission } from "@/lib/api-helpers";
import { assertSkuAvailable, parseProductInput, type ProductBody } from "@/lib/product-input";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const session = await auth();
    const { orgId } = requireOrg(session);
    const rows = await db
      .select()
      .from(products)
      .where(eq(products.organizationId, orgId))
      .orderBy(desc(products.createdAt));
    return NextResponse.json({ products: rows });
  } catch (error) {
    return jsonError(error);
  }
}

export async function POST(request: Request) {
  try {
    const session = await auth();
    const { orgId } = requirePermission(session, "products.write");
    const input = parseProductInput(await readJson<ProductBody>(request));

    await assertSkuAvailable(orgId, input.sku);
    await assertWithinLimit(session, "products");

    const created = await insertReturning(products, { organizationId: orgId, ...input });
    await logActivity(orgId, session.user.id, session.user.name, "created", "product", `Added ${created.name} (${created.sku})`);
    return NextResponse.json({ product: created }, { status: 201 });
  } catch (error) {
    return jsonError(error);
  }
}
