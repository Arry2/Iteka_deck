import { NextResponse } from "next/server";
import { and, desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { products } from "@/db/schema";
import { insertReturning } from "@/db/crud";
import { assertWithinLimit, auth, clientRefOf, isUniqueViolation, jsonError, logActivity, readJson, requireOrg, requirePermission } from "@/lib/api-helpers";
import { assertBarcodeAvailable, assertSkuAvailable, parseProductInput, type ProductBody } from "@/lib/product-input";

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

/** A product already created under this offline id. */
async function existingByClientRef(orgId: number, clientRef: string) {
  const [found] = await db
    .select()
    .from(products)
    .where(and(eq(products.organizationId, orgId), eq(products.clientRef, clientRef)))
    .limit(1);
  return found ? NextResponse.json({ product: found, duplicate: true }, { status: 200 }) : null;
}

export async function POST(request: Request) {
  let orgIdForRetry = 0;
  let clientRef: string | null = null;
  try {
    const session = await auth();
    const { orgId } = requirePermission(session, "products.write");
    const body = await readJson<ProductBody & { clientRef?: string }>(request);
    clientRef = clientRefOf(body.clientRef);
    orgIdForRetry = orgId;
    if (clientRef) {
      const already = await existingByClientRef(orgId, clientRef);
      if (already) return already;
    }
    const input = parseProductInput(body);

    await assertSkuAvailable(orgId, input.sku);
    await assertBarcodeAvailable(orgId, input.barcode);
    await assertWithinLimit(session, "products");

    const created = await insertReturning(products, { organizationId: orgId, ...input, clientRef });
    await logActivity(orgId, session.user.id, session.user.name, "created", "product", `Added ${created.name} (${created.sku})`);
    return NextResponse.json({ product: created }, { status: 201 });
  } catch (error) {
    if (clientRef && orgIdForRetry && isUniqueViolation(error)) {
      const already = await existingByClientRef(orgIdForRetry, clientRef).catch(() => null);
      if (already) return already;
    }
    return jsonError(error);
  }
}
