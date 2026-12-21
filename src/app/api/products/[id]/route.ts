import { NextResponse } from "next/server";
import { deleteMediaFor } from "@/lib/media";
import { and, eq } from "drizzle-orm";
import { products, stockAdjustments } from "@/db/schema";
import { deleteReturning, updateReturning, withTransaction } from "@/db/crud";
import { ApiError, auth, jsonError, logActivity, parseId, readJson, reference, requireManager, requirePermission } from "@/lib/api-helpers";
import { assertBarcodeAvailable, assertSkuAvailable, parseProductInput, type ProductBody } from "@/lib/product-input";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, { params }: Params) {
  try {
    const session = await auth();
    const { orgId } = requirePermission(session, "products.write");
    const productId = parseId((await params).id, "product id");
    const body = await readJson<ProductBody>(request);
    const input = parseProductInput(body);

    const { updated, before } = await withTransaction(async (tx) => {
      const scope = and(eq(products.id, productId), eq(products.organizationId, orgId));
      const [current] = await tx.select().from(products).where(scope).limit(1);
      if (!current) throw new ApiError("Product not found.", 404, "not_found");
      await assertSkuAvailable(orgId, input.sku, productId, tx);
      await assertBarcodeAvailable(orgId, input.barcode, productId, tx);
      // A partial edit (e.g. only the sale price) must not reset what it didn't send.
      const keep: Array<[keyof ProductBody, keyof typeof current & keyof typeof input]> = [
        ["stockQty", "stockQty"],
        ["reorderLevel", "reorderLevel"],
        ["cost", "costCents"],
        ["category", "category"],
        ["description", "description"],
        ["unit", "unit"],
        ["status", "status"],
        ["taxType", "taxType"],
      ];
      for (const [field, column] of keep) {
        if (body[field] === undefined) (input as Record<string, unknown>)[column] = current[column];
      }

      const row = await updateReturning(products, productId, input, {
        where: eq(products.organizationId, orgId),
        exec: tx,
      });
      if (!row) throw new ApiError("Product not found.", 404, "not_found");

      // Editing the on-hand quantity directly is recorded as a recount so the
      // stock history stays complete.
      const delta = input.stockQty - current.stockQty;
      if (delta !== 0) {
        await tx.insert(stockAdjustments).values({
          organizationId: orgId,
          reference: reference("ADJ"),
          productId,
          type: "recount",
          quantity: delta,
          balanceAfter: input.stockQty,
          reason: "Quantity edited on the product form",
          createdBy: session.user.id,
        });
      }
      return { updated: row, before: current };
    });

    const detail =
      before.stockQty !== updated.stockQty
        ? `Updated ${updated.name} (stock ${before.stockQty} → ${updated.stockQty})`
        : `Updated ${updated.name}`;
    await logActivity(orgId, session.user.id, session.user.name, "updated", "product", detail);
    return NextResponse.json({ product: updated });
  } catch (error) {
    return jsonError(error);
  }
}

export async function DELETE(_request: Request, { params }: Params) {
  try {
    const session = await auth();
    const { orgId } = requireManager(session);
    const productId = parseId((await params).id, "product id");

    const deleted = await deleteReturning(products, productId, { where: eq(products.organizationId, orgId) });
    if (!deleted) throw new ApiError("Product not found.", 404, "not_found");

    await deleteMediaFor(orgId, "product", productId);
    await logActivity(orgId, session.user.id, session.user.name, "deleted", "product", `Deleted ${deleted.name}`);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return jsonError(error);
  }
}
