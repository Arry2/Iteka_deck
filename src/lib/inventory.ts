import "server-only";

import { and, eq, gte, inArray, sql } from "drizzle-orm";
import { products } from "@/db/schema";
import { updateWhere, type Executor } from "@/db/crud";
import { ApiError } from "@/lib/api-helpers";

export type StockDelta = { productId: number; quantity: number };

/** Sums deltas per product and drops zero / invalid entries. */
export function mergeDeltas(deltas: StockDelta[]) {
  const merged = new Map<number, number>();
  for (const delta of deltas) {
    if (!Number.isSafeInteger(delta.productId) || delta.productId <= 0) continue;
    if (!Number.isFinite(delta.quantity)) continue;
    merged.set(delta.productId, (merged.get(delta.productId) ?? 0) + delta.quantity);
  }
  for (const [id, qty] of merged) if (qty === 0) merged.delete(id);
  return merged;
}

/**
 * Applies signed stock deltas to products of ONE organisation.
 *
 * Decrements are conditional (`stock_qty + delta >= 0`), so stock can never go
 * negative and two concurrent sales cannot oversell the same units. When a
 * decrement cannot be satisfied an ApiError (409) is thrown — call this inside
 * `withTransaction` so the whole document is rolled back.
 *
 * Products that no longer exist (deleted) are skipped silently.
 */
export async function applyStockDeltas(exec: Executor, orgId: number, deltas: StockDelta[]) {
  const merged = mergeDeltas(deltas);
  if (merged.size === 0) return;

  // Apply in id order so concurrent transactions lock rows consistently.
  for (const productId of [...merged.keys()].sort((a, b) => a - b)) {
    const quantity = merged.get(productId) ?? 0;
    const scope = and(eq(products.id, productId), eq(products.organizationId, orgId));
    const touched = await updateWhere(
      products,
      // SQL expression: increment in place so concurrent writers can't lose updates.
      { stockQty: sql`${products.stockQty} + ${quantity}` as unknown as number },
      quantity < 0 ? and(scope, gte(sql`${products.stockQty} + ${quantity}`, 0)) : scope,
      exec,
    );
    if (touched === 0 && quantity < 0) {
      const [row] = await exec
        .select({ name: products.name, stockQty: products.stockQty })
        .from(products)
        .where(scope)
        .limit(1);
      if (!row) continue; // product deleted — nothing to adjust
      throw new ApiError(
        `Not enough stock for ${row.name}: ${row.stockQty} available, ${Math.abs(quantity)} needed.`,
        409,
        "insufficient_stock",
      );
    }
  }
}

/** Loads the given products of one organisation, keyed by id. */
export async function loadOrgProducts(exec: Executor, orgId: number, productIds: number[]) {
  const ids = [...new Set(productIds)].filter((n) => n > 0);
  if (ids.length === 0) return new Map<number, typeof products.$inferSelect>();
  const rows = await exec
    .select()
    .from(products)
    .where(and(eq(products.organizationId, orgId), inArray(products.id, ids)));
  return new Map(rows.map((row) => [row.id, row]));
}

