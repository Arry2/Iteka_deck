import { NextResponse } from "next/server";
import { desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { purchaseItems, purchases } from "@/db/schema";
import { insertReturning, withTransaction } from "@/db/crud";
import { ApiError, assertModule, auth, jsonError, logActivity, optionalString, readJson, reference, requireOrg, requirePermission } from "@/lib/api-helpers";
import {
  clampTaxRate,
  normaliseLines,
  orgTaxRate,
  parseDate,
  pickStatus,
  PURCHASE_STATUSES,
  type LineInput,
} from "@/lib/documents";
import { applyStockDeltas, loadOrgProducts } from "@/lib/inventory";
import { formatMoney } from "@/lib/format";

export const dynamic = "force-dynamic";

type PurchaseInput = {
  supplierName?: string;
  status?: string;
  taxRateBp?: number | string;
  notes?: string;
  purchasedAt?: string;
  items?: LineInput[];
};

export async function GET() {
  try {
    const session = await auth();
    const { orgId } = requireOrg(session);
    const rows = await db
      .select()
      .from(purchases)
      .where(eq(purchases.organizationId, orgId))
      .orderBy(desc(purchases.purchasedAt))
      .limit(200);
    return NextResponse.json({ purchases: rows });
  } catch (error) {
    return jsonError(error);
  }
}

export async function POST(request: Request) {
  try {
    const session = await auth();
    const { orgId } = requirePermission(session, "stock.write");
    assertModule(session, "purchases");
    const body = await readJson<PurchaseInput>(request);
    const lines = normaliseLines(body.items, "unitCostCents");
    const supplierName = optionalString(body.supplierName, 160);
    if (!supplierName) throw new ApiError("Supplier name is required.", 422, "validation");
    const status = pickStatus(body.status, PURCHASE_STATUSES, "received");
    const purchasedAt = parseDate(body.purchasedAt, new Date(), "purchase date", { notFuture: true });

    const created = await withTransaction(async (tx) => {
      // Default to the organisation's configured tax rate.
      const taxRateBp =
        body.taxRateBp === undefined ? await orgTaxRate(tx, orgId) : clampTaxRate(body.taxRateBp, 0);
      const catalogue = await loadOrgProducts(tx, orgId, lines.map((l) => l.productId));
      const priced = lines.map((line) => {
        const product = catalogue.get(line.productId);
        if (!product) throw new ApiError("One of the selected products no longer exists.", 404, "not_found");
        return {
          productId: product.id,
          productName: product.name,
          quantity: line.quantity,
          unitCostCents: line.unitCents > 0 ? line.unitCents : product.costCents,
        };
      });
      const subtotalCents = priced.reduce((sum, l) => sum + l.quantity * l.unitCostCents, 0);
      const taxCents = Math.round((subtotalCents * taxRateBp) / 10000);
      if (subtotalCents + taxCents > 2_000_000_000) {
        throw new ApiError("This purchase is too large. Split it into smaller orders.", 422, "validation");
      }

      const purchase = await insertReturning(
        purchases,
        {
          organizationId: orgId,
          reference: reference("PO"),
          supplierName,
          status,
          subtotalCents,
          taxCents,
          totalCents: subtotalCents + taxCents,
          notes: optionalString(body.notes, 1000),
          createdBy: session.user.id,
          purchasedAt,
        },
        tx,
      );

      await tx.insert(purchaseItems).values(
        priced.map((line) => ({
          purchaseId: purchase.id,
          productId: line.productId,
          productName: line.productName,
          quantity: line.quantity,
          unitCostCents: line.unitCostCents,
          lineTotalCents: line.quantity * line.unitCostCents,
        })),
      );

      if (status === "received") {
        await applyStockDeltas(
          tx,
          orgId,
          priced.map((line) => ({ productId: line.productId, quantity: line.quantity })),
        );
      }
      return purchase;
    });

    await logActivity(
      orgId,
      session.user.id,
      session.user.name,
      "created",
      "purchase",
      `Logged purchase ${created.reference} for ${formatMoney(created.totalCents, session.org.currency)}`,
    );
    const items = await db.select().from(purchaseItems).where(eq(purchaseItems.purchaseId, created.id));
    return NextResponse.json({ purchase: created, items }, { status: 201 });
  } catch (error) {
    return jsonError(error);
  }
}
