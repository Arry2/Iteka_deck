import { NextResponse } from "next/server";
import { and, desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { products, stockAdjustments } from "@/db/schema";
import { insertReturning, withTransaction } from "@/db/crud";
import { ApiError, assertModule, auth, boundedInt, jsonError, logActivity, optionalString, readJson, reference, requireOrg, requirePermission, toInt } from "@/lib/api-helpers";
import { applyStockDeltas } from "@/lib/inventory";

export const dynamic = "force-dynamic";

type Body = {
  productId?: number | string;
  type?: string;
  quantity?: number | string;
  reason?: string;
};

/** Direction of each adjustment type — must match the Stock control UI. */
const DIRECTION: Record<string, 1 | -1> = {
  restock: 1,
  return: 1,
  recount: -1,
  damage: -1,
  theft: -1,
};

export async function GET() {
  try {
    const session = await auth();
    const { orgId } = requireOrg(session);
    const rows = await db
      .select({
        id: stockAdjustments.id,
        reference: stockAdjustments.reference,
        productId: stockAdjustments.productId,
        productName: products.name,
        sku: products.sku,
        type: stockAdjustments.type,
        quantity: stockAdjustments.quantity,
        balanceAfter: stockAdjustments.balanceAfter,
        reason: stockAdjustments.reason,
        createdAt: stockAdjustments.createdAt,
      })
      .from(stockAdjustments)
      .leftJoin(products, eq(products.id, stockAdjustments.productId))
      .where(eq(stockAdjustments.organizationId, orgId))
      .orderBy(desc(stockAdjustments.createdAt))
      .limit(200);
    return NextResponse.json({ adjustments: rows });
  } catch (error) {
    return jsonError(error);
  }
}

export async function POST(request: Request) {
  try {
    const session = await auth();
    const { orgId } = requirePermission(session, "stock.write");
    assertModule(session, "stockAdjustments");
    const body = await readJson<Body>(request);
    const productId = toInt(body.productId, 0);
    if (productId <= 0) throw new ApiError("Select a product.", 422, "validation");

    const type = String(body.type) in DIRECTION ? String(body.type) : "restock";
    const magnitude = Math.abs(boundedInt(body.quantity, { min: -1_000_000, max: 1_000_000 }));
    if (magnitude <= 0) throw new ApiError("Enter a quantity greater than zero.", 422, "validation");
    const delta = DIRECTION[type] * magnitude;

    const { adjustment, product } = await withTransaction(async (tx) => {
      const scope = and(eq(products.id, productId), eq(products.organizationId, orgId));
      const [current] = await tx.select().from(products).where(scope).limit(1);
      if (!current) throw new ApiError("Product not found.", 404, "not_found");

      await applyStockDeltas(tx, orgId, [{ productId, quantity: delta }]);
      const [after] = await tx.select().from(products).where(scope).limit(1);

      const created = await insertReturning(
        stockAdjustments,
        {
          organizationId: orgId,
          reference: reference("ADJ"),
          productId,
          type,
          quantity: delta,
          balanceAfter: after.stockQty,
          reason: optionalString(body.reason, 500) ?? (type === "recount" ? "Cycle count" : "Manual adjustment"),
          createdBy: session.user.id,
        },
        tx,
      );
      return { adjustment: created, product: after };
    });

    await logActivity(
      orgId,
      session.user.id,
      session.user.name,
      "adjusted",
      "stock",
      `${delta > 0 ? "Added" : "Removed"} ${magnitude} × ${product.name}`,
    );

    return NextResponse.json(
      { adjustment: { ...adjustment, productName: product.name, sku: product.sku }, product },
      { status: 201 },
    );
  } catch (error) {
    return jsonError(error);
  }
}
