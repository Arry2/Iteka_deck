import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { purchaseItems, purchases } from "@/db/schema";
import { updateReturning, withTransaction } from "@/db/crud";
import { ApiError, assertModule, auth, jsonError, logActivity, optionalString, parseId, readJson, requireManager, requireOrg, requirePermission } from "@/lib/api-helpers";
import {
  clampTaxRate,
  normaliseLines,
  parseDate,
  pickStatus,
  PURCHASE_STATUSES,
  type LineInput,
} from "@/lib/documents";
import { applyStockDeltas, loadOrgProducts, type StockDelta } from "@/lib/inventory";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

type PurchaseInput = {
  supplierName?: string;
  status?: string;
  taxRateBp?: number | string;
  notes?: string;
  purchasedAt?: string;
  items?: LineInput[];
};

export async function GET(_request: Request, { params }: Params) {
  try {
    const session = await auth();
    const { orgId } = requireOrg(session);
    const purchaseId = parseId((await params).id, "purchase id");
    const [purchase] = await db
      .select()
      .from(purchases)
      .where(and(eq(purchases.id, purchaseId), eq(purchases.organizationId, orgId)))
      .limit(1);
    if (!purchase) throw new ApiError("Purchase not found.", 404, "not_found");
    const items = await db.select().from(purchaseItems).where(eq(purchaseItems.purchaseId, purchaseId));
    return NextResponse.json({ purchase, items });
  } catch (error) {
    return jsonError(error);
  }
}

export async function PATCH(request: Request, { params }: Params) {
  try {
    const session = await auth();
    const { orgId } = requirePermission(session, "stock.write");
    assertModule(session, "purchases");
    const purchaseId = parseId((await params).id, "purchase id");
    const body = await readJson<PurchaseInput>(request);
    const newLines = Array.isArray(body.items) && body.items.length > 0 ? normaliseLines(body.items, "unitCostCents") : null;

    const updated = await withTransaction(async (tx) => {
      const scope = and(eq(purchases.id, purchaseId), eq(purchases.organizationId, orgId));
      const [existing] = await tx.select().from(purchases).where(scope).limit(1);
      if (!existing) throw new ApiError("Purchase not found.", 404, "not_found");
      const existingItems = await tx.select().from(purchaseItems).where(eq(purchaseItems.purchaseId, purchaseId));
      const nextStatus = pickStatus(
        body.status,
        PURCHASE_STATUSES,
        existing.status as (typeof PURCHASE_STATUSES)[number],
      );

      let lines = existingItems.map((item) => ({
        productId: item.productId ?? 0,
        productName: item.productName,
        quantity: item.quantity,
        unitCostCents: item.unitCostCents,
      }));
      if (newLines) {
        const catalogue = await loadOrgProducts(tx, orgId, newLines.map((l) => l.productId));
        lines = newLines.map((line) => {
          const product = catalogue.get(line.productId);
          if (!product) throw new ApiError("One of the selected products no longer exists.", 404, "not_found");
          return {
            productId: product.id,
            productName: product.name,
            quantity: line.quantity,
            unitCostCents: line.unitCents > 0 ? line.unitCents : product.costCents,
          };
        });
      }

      const existingRate = existing.subtotalCents > 0 ? Math.round((existing.taxCents / existing.subtotalCents) * 10000) : 0;
      const taxRateBp = body.taxRateBp === undefined ? existingRate : clampTaxRate(body.taxRateBp, existingRate);
      const subtotalCents = lines.reduce((sum, l) => sum + l.quantity * l.unitCostCents, 0);
      const taxCents = Math.round((subtotalCents * taxRateBp) / 10000);
      if (subtotalCents + taxCents > 2_000_000_000) {
        throw new ApiError("This purchase is too large. Split it into smaller orders.", 422, "validation");
      }

      const row = await updateReturning(
        purchases,
        purchaseId,
        {
          supplierName: optionalString(body.supplierName, 160) ?? existing.supplierName,
          status: nextStatus,
          subtotalCents,
          taxCents,
          totalCents: subtotalCents + taxCents,
          notes: body.notes === undefined ? existing.notes : optionalString(body.notes, 1000),
          purchasedAt: parseDate(body.purchasedAt, existing.purchasedAt, "purchase date", { notFuture: true }),
        },
        { where: eq(purchases.organizationId, orgId), exec: tx },
      );
      if (!row) throw new ApiError("Purchase not found.", 404, "not_found");

      if (newLines) {
        await tx.delete(purchaseItems).where(eq(purchaseItems.purchaseId, purchaseId));
        await tx.insert(purchaseItems).values(
          lines.map((line) => ({
            purchaseId,
            productId: line.productId,
            productName: line.productName,
            quantity: line.quantity,
            unitCostCents: line.unitCostCents,
            lineTotalCents: line.quantity * line.unitCostCents,
          })),
        );
      }

      // Received stock is reversed, then the new version is received again.
      const deltas: StockDelta[] = [];
      if (existing.status === "received") {
        for (const item of existingItems) if (item.productId) deltas.push({ productId: item.productId, quantity: -item.quantity });
      }
      if (nextStatus === "received") {
        for (const line of lines) if (line.productId) deltas.push({ productId: line.productId, quantity: line.quantity });
      }
      await applyStockDeltas(tx, orgId, deltas);
      return row;
    });

    await logActivity(orgId, session.user.id, session.user.name, "updated", "purchase", `Updated purchase ${updated.reference}`);
    const items = await db.select().from(purchaseItems).where(eq(purchaseItems.purchaseId, purchaseId));
    return NextResponse.json({ purchase: updated, items });
  } catch (error) {
    return jsonError(error);
  }
}

export async function DELETE(_request: Request, { params }: Params) {
  try {
    const session = await auth();
    const { orgId } = requireManager(session);
    assertModule(session, "purchases");
    const purchaseId = parseId((await params).id, "purchase id");

    const removed = await withTransaction(async (tx) => {
      const scope = and(eq(purchases.id, purchaseId), eq(purchases.organizationId, orgId));
      const [existing] = await tx.select().from(purchases).where(scope).limit(1);
      if (!existing) throw new ApiError("Purchase not found.", 404, "not_found");
      const existingItems = await tx.select().from(purchaseItems).where(eq(purchaseItems.purchaseId, purchaseId));
      if (existing.status === "received") {
        await applyStockDeltas(
          tx,
          orgId,
          existingItems
            .filter((item) => item.productId)
            .map((item) => ({ productId: item.productId as number, quantity: -item.quantity })),
        );
      }
      await tx.delete(purchases).where(scope);
      return existing;
    });

    await logActivity(orgId, session.user.id, session.user.name, "deleted", "purchase", `Deleted purchase ${removed.reference}`);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return jsonError(error);
  }
}
