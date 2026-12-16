import { NextResponse } from "next/server";
import { encodeId } from "@/lib/opaque-id";
import { ebmSettings, issueTaxReceipt } from "@/lib/tax-receipts";
import { companyBrand, notifyCustomer } from "@/lib/notify";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { saleItems, sales } from "@/db/schema";
import { updateReturning, withTransaction } from "@/db/crud";
import { ApiError, auth, boundedInt, jsonError, logActivity, optionalString, parseId, readJson, requireManager, requireOrg, requirePermission } from "@/lib/api-helpers";
import {
  clampTaxRate,
  computeSaleTotals,
  normaliseLines,
  parseDate,
  pickStatus,
  resolveCustomerId,
  SALE_STATUSES,
  type LineInput,
} from "@/lib/documents";
import { applyStockDeltas, loadOrgProducts, type StockDelta } from "@/lib/inventory";
import { formatMoney } from "@/lib/format";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

type SaleInput = {
  customerId?: number | string | null;
  status?: string;
  paymentMethod?: string;
  discountCents?: number | string;
  taxRateBp?: number | string;
  notes?: string;
  soldAt?: string;
  items?: LineInput[];
};

export async function GET(_request: Request, { params }: Params) {
  try {
    const session = await auth();
    const { orgId } = requireOrg(session);
    const saleId = parseId((await params).id, "sale id");
    const [sale] = await db
      .select()
      .from(sales)
      .where(and(eq(sales.id, saleId), eq(sales.organizationId, orgId)))
      .limit(1);
    if (!sale) throw new ApiError("Sale not found.", 404, "not_found");
    const items = await db.select().from(saleItems).where(eq(saleItems.saleId, saleId));
    return NextResponse.json({ sale: { ...sale, docId: encodeId("sale", sale.id) }, items });
  } catch (error) {
    return jsonError(error);
  }
}

export async function PATCH(request: Request, { params }: Params) {
  try {
    const session = await auth();
    const { orgId } = requirePermission(session, "sales.write");
    const saleId = parseId((await params).id, "sale id");
    const body = await readJson<SaleInput>(request);
    const replacingItems = Array.isArray(body.items) && body.items.length > 0;
    const newLines = replacingItems ? normaliseLines(body.items, "unitPriceCents") : null;

    let previous: { status: string; shopCustomerId: number | null } = { status: "", shopCustomerId: null };
    const updated = await withTransaction(async (tx) => {
      const scope = and(eq(sales.id, saleId), eq(sales.organizationId, orgId));
      const [existing] = await tx.select().from(sales).where(scope).limit(1);
      if (!existing) throw new ApiError("Sale not found.", 404, "not_found");
      const existingItems = await tx.select().from(saleItems).where(eq(saleItems.saleId, saleId));
      const nextStatus = pickStatus(body.status, SALE_STATUSES, existing.status as (typeof SALE_STATUSES)[number]);
      previous = { status: existing.status, shopCustomerId: existing.shopCustomerId };

      // Tax bands of the products on the sale: only band B carries the tax rate.
      const bands = await loadOrgProducts(tx, orgId, existingItems.map((i) => i.productId ?? 0));
      let lines: Array<{ productId: number; productName: string; quantity: number; unitPriceCents: number; unitCostCents: number; taxType?: string | null }> = existingItems.map((item) => ({
        productId: item.productId ?? 0,
        productName: item.productName,
        quantity: item.quantity,
        unitPriceCents: item.unitPriceCents,
        unitCostCents: item.unitCostCents,
        taxType: bands.get(item.productId ?? 0)?.taxType ?? "B",
      }));
      // The rate the sale was taxed at, measured on its taxable (band B) part.
      const oldTaxable = lines.reduce((sum, l) => sum + (l.taxType === "B" ? l.quantity * l.unitPriceCents : 0), 0);
      const oldTaxBase = existing.subtotalCents > 0 ? oldTaxable - (existing.discountCents * oldTaxable) / existing.subtotalCents : 0;

      if (newLines) {
        const catalogue = await loadOrgProducts(tx, orgId, newLines.map((l) => l.productId));
        const previous = new Map(existingItems.map((i) => [i.productId ?? 0, i]));
        lines = newLines.map((line) => {
          const product = catalogue.get(line.productId);
          if (!product) throw new ApiError("One of the selected products no longer exists.", 404, "not_found");
          const before = previous.get(line.productId);
          return {
            productId: product.id,
            productName: product.name,
            quantity: line.quantity,
            unitPriceCents: line.unitCents > 0 ? line.unitCents : product.priceCents,
            // Keep the historical cost for lines that were already on the sale.
            unitCostCents: before ? before.unitCostCents : product.costCents,
            taxType: product.taxType,
          };
        });
      }

      // Keep the sale's existing tax rate unless a new one is supplied.
      const existingRate = oldTaxBase > 0 ? Math.round((existing.taxCents / oldTaxBase) * 10000) : 0;
      const taxRateBp = body.taxRateBp === undefined ? existingRate : clampTaxRate(body.taxRateBp, existingRate);
      const discountCents =
        body.discountCents === undefined ? existing.discountCents : boundedInt(body.discountCents);
      const totals = computeSaleTotals(lines, discountCents, taxRateBp);

      const customerId =
        body.customerId === undefined ? existing.customerId : await resolveCustomerId(tx, orgId, body.customerId);

      const row = await updateReturning(
        sales,
        saleId,
        {
          customerId,
          status: nextStatus,
          paymentMethod: optionalString(body.paymentMethod, 30) ?? existing.paymentMethod,
          ...totals,
          // Marked paid = paid in full; otherwise keep what was received (never more than the total).
          paidCents: nextStatus === "paid" ? totals.totalCents : Math.min(existing.paidCents, totals.totalCents),
          notes: body.notes === undefined ? existing.notes : optionalString(body.notes, 1000),
          soldAt: parseDate(body.soldAt, existing.soldAt, "sale date", { notFuture: true }),
        },
        { where: eq(sales.organizationId, orgId), exec: tx },
      );
      if (!row) throw new ApiError("Sale not found.", 404, "not_found");

      if (newLines) {
        await tx.delete(saleItems).where(eq(saleItems.saleId, saleId));
        await tx.insert(saleItems).values(
          lines.map((line) => ({
            saleId,
            productId: line.productId,
            productName: line.productName,
            quantity: line.quantity,
            unitPriceCents: line.unitPriceCents,
            unitCostCents: line.unitCostCents,
            lineTotalCents: line.quantity * line.unitPriceCents,
          })),
        );
      }

      // Reconcile stock: give back what the old version held, take what the new one holds.
      const deltas: StockDelta[] = [];
      if (existing.status !== "refunded") {
        for (const item of existingItems) if (item.productId) deltas.push({ productId: item.productId, quantity: item.quantity });
      }
      if (nextStatus !== "refunded") {
        for (const line of lines) if (line.productId) deltas.push({ productId: line.productId, quantity: -line.quantity });
      }
      await applyStockDeltas(tx, orgId, deltas);
      return row;
    });

    await logActivity(
      orgId,
      session.user.id,
      session.user.name,
      "updated",
      "sale",
      `Updated sale ${updated.reference} (${formatMoney(updated.totalCents, session.org.currency)})`,
    );

    if (previous.shopCustomerId && updated.status !== previous.status) {
      const brand = await companyBrand(orgId);
      const messages: Record<string, [string, string]> = {
        paid: [`Order ${updated.reference} delivered`, "Your order is delivered and paid. Confirm it in your account to get your invoice."],
        pending: [`Order ${updated.reference} is being prepared`, "We'll call you to arrange delivery or pick-up."],
        refunded: [`Order ${updated.reference} refunded`, `${brand?.name ?? "The company"} refunded this order.`],
      };
      const message = messages[updated.status];
      if (message) {
        await notifyCustomer(orgId, previous.shopCustomerId, {
          kind: `order_${updated.status}`,
          title: message[0],
          body: message[1],
          link: brand ? `/shop/${brand.slug}/account?tab=orders` : null,
        });
      }
    }
    // A refunded sale that had a tax receipt gets a refund receipt (RRA requires one).
    if (updated.status === "paid" && previous.status !== "paid") {
      const cfg = await ebmSettings(orgId);
      if (cfg.mode !== "off") await issueTaxReceipt(orgId, saleId, "sale").catch(() => null);
    }
    if (updated.status === "refunded" && previous.status !== "refunded") {
      const cfg = await ebmSettings(orgId);
      if (cfg.mode !== "off") await issueTaxReceipt(orgId, saleId, "refund").catch(() => null);
    }
    const items = await db.select().from(saleItems).where(eq(saleItems.saleId, saleId));
    return NextResponse.json({ sale: { ...updated, docId: encodeId("sale", updated.id) }, items });
  } catch (error) {
    return jsonError(error);
  }
}

export async function DELETE(_request: Request, { params }: Params) {
  try {
    const session = await auth();
    const { orgId } = requireManager(session);
    const saleId = parseId((await params).id, "sale id");

    const removed = await withTransaction(async (tx) => {
      const scope = and(eq(sales.id, saleId), eq(sales.organizationId, orgId));
      const [existing] = await tx.select().from(sales).where(scope).limit(1);
      if (!existing) throw new ApiError("Sale not found.", 404, "not_found");
      const existingItems = await tx.select().from(saleItems).where(eq(saleItems.saleId, saleId));
      if (existing.status !== "refunded") {
        await applyStockDeltas(
          tx,
          orgId,
          existingItems
            .filter((item) => item.productId)
            .map((item) => ({ productId: item.productId as number, quantity: item.quantity })),
        );
      }
      await tx.delete(sales).where(scope);
      return existing;
    });

    await logActivity(orgId, session.user.id, session.user.name, "deleted", "sale", `Deleted sale ${removed.reference}`);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return jsonError(error);
  }
}
