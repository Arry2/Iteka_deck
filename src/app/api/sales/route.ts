import { NextResponse } from "next/server";
import { encodeId } from "@/lib/opaque-id";
import { and, desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { saleItems, sales, orderPayments } from "@/db/schema";
import { insertReturning, withTransaction } from "@/db/crud";
import { ApiError, assertWithinLimit, auth, boundedInt, clientRefOf, isUniqueViolation, jsonError, logActivity, optionalString, readJson, reference, requireOrg, requirePermission } from "@/lib/api-helpers";
import {
  clampTaxRate,
  computeSaleTotals,
  normaliseLines,
  orgTaxRate,
  recordedNow,
  pickStatus,
  resolveCustomerId,
  SALE_STATUSES,
  type LineInput,
} from "@/lib/documents";
import { applyStockDeltas, loadOrgProducts } from "@/lib/inventory";
import { formatMoney, parseMoneyToCents } from "@/lib/format";
import { rateFor } from "@/lib/fx";
import { normaliseTin, TIN_HINT } from "@/lib/tin";
import { ebmSettings, issueTaxReceipt } from "@/lib/tax-receipts";
import { assertCreditAllowed } from "@/lib/credit";

export const dynamic = "force-dynamic";

type SaleInput = {
  customerId?: number | string | null;
  status?: string;
  paymentMethod?: string;
  discountCents?: number | string;
  taxRateBp?: number | string;
  notes?: string;
  soldAt?: string;
  items?: LineInput[];
  clientRef?: string;
  /** Paid in a foreign currency: its code and the amount received in it ("50" = 50 USD). */
  fxCurrency?: string | null;
  fxAmount?: string | number | null;
  /** Buyer's TIN for the tax receipt (businesses that claim VAT back). */
  customerTin?: string | null;
  /** Owners/admins: allow this sale on credit even over the customer's limit. */
  overrideCredit?: boolean;
  /** Card approval code or MoMo transaction ID for a sale paid now. */
  paymentReference?: string;
};

/** A sale already saved under this offline id, answered as if just created. */
async function existingByClientRef(orgId: number, clientRef: string) {
  const [found] = await db
    .select()
    .from(sales)
    .where(and(eq(sales.organizationId, orgId), eq(sales.clientRef, clientRef)))
    .limit(1);
  if (!found) return null;
  const items = await db.select().from(saleItems).where(eq(saleItems.saleId, found.id));
  return NextResponse.json({ sale: { ...found, docId: encodeId("sale", found.id) }, items, duplicate: true }, { status: 200 });
}

export async function GET() {
  try {
    const session = await auth();
    const { orgId } = requireOrg(session);
    const rows = await db
      .select()
      .from(sales)
      .where(eq(sales.organizationId, orgId))
      .orderBy(desc(sales.soldAt))
      .limit(300);
    return NextResponse.json({ sales: rows.map((s) => ({ ...s, docId: encodeId("sale", s.id) })) });
  } catch (error) {
    return jsonError(error);
  }
}

export async function POST(request: Request) {
  let orgIdForRetry = 0;
  let clientRef: string | null = null;
  try {
    const session = await auth();
    const { orgId, canManage } = requirePermission(session, "sales.write");
    const body = await readJson<SaleInput>(request);
    if (typeof body.paymentReference === "string" && body.paymentReference.trim().length > 80) {
      throw new ApiError("The approval code / MoMo transaction ID is at most 80 characters.", 422, "validation");
    }
    clientRef = clientRefOf(body.clientRef);
    orgIdForRetry = orgId;
    if (clientRef) {
      const already = await existingByClientRef(orgId, clientRef);
      if (already) return already;
    }
    const lines = normaliseLines(body.items, "unitPriceCents");
    const status = pickStatus(body.status, SALE_STATUSES, "paid");
    const soldAt = recordedNow(body.soldAt, "sale date");

    const created = await withTransaction(async (tx) => {
      if (status === "paid") await assertWithinLimit(session, "salesPerMonth", tx);

      const catalogue = await loadOrgProducts(tx, orgId, lines.map((l) => l.productId));
      const priced = lines.map((line) => {
        const product = catalogue.get(line.productId);
        if (!product) throw new ApiError("One of the selected products no longer exists.", 404, "not_found");
        if (product.status === "archived") {
          throw new ApiError(`${product.name} is archived and cannot be sold.`, 422, "validation");
        }
        return {
          productId: product.id,
          productName: product.name,
          quantity: line.quantity,
          unitPriceCents: line.unitCents > 0 ? line.unitCents : product.priceCents,
          unitCostCents: product.costCents,
          taxType: product.taxType,
        };
      });

      const customerId = await resolveCustomerId(tx, orgId, body.customerId);
      // Paid in another currency: keep the amount received and the rate used.
      const buyerTin = normaliseTin(body.customerTin);
      if (buyerTin === false) throw new ApiError(`Check the buyer's TIN. ${TIN_HINT}`, 422, "validation");
      let fx: { fxCurrency: string; fxAmountCents: number; fxRate: string } | null = null;
      const fxCurrency = String(body.fxCurrency ?? "").toUpperCase();
      if (fxCurrency && fxCurrency !== session.org.currency) {
        const rate = await rateFor(orgId, fxCurrency);
        if (!rate) throw new ApiError(`There's no exchange rate for ${fxCurrency}. Add it under Exchange rates.`, 422, "validation");
        const fxAmountCents = parseMoneyToCents(body.fxAmount ?? "");
        if (fxAmountCents <= 0) throw new ApiError(`Enter how much was received in ${fxCurrency}.`, 422, "validation");
        fx = { fxCurrency, fxAmountCents, fxRate: rate };
      }
      const taxRateBp =
        body.taxRateBp === undefined ? await orgTaxRate(tx, orgId) : clampTaxRate(body.taxRateBp, 0);
      const totals = computeSaleTotals(priced, boundedInt(body.discountCents), taxRateBp);
      if (fx && status === "paid" && Math.round(fx.fxAmountCents * Number(fx.fxRate)) < totals.totalCents) {
        throw new ApiError(`${fx.fxCurrency} received is less than the total. Enter the full amount, or record the sale as pending.`, 422, "validation");
      }

      // On credit (not paid now): keep within the customer's credit limit.
      if (status === "pending") {
        await assertCreditAllowed(tx, orgId, customerId, totals.totalCents, { override: Boolean(body.overrideCredit) && canManage, currency: session.org.currency });
      }

      const sale = await insertReturning(
        sales,
        {
          organizationId: orgId,
          reference: reference("INV"),
          customerId,
          status,
          paymentMethod: optionalString(body.paymentMethod, 30) ?? "cash",
          ...totals,
          // A paid sale is paid in full; a pending one starts with nothing received.
          paidCents: status === "paid" ? totals.totalCents : 0,
          notes: optionalString(body.notes, 1000),
          soldBy: session.user.id,
          soldAt,
          clientRef,
          ...(fx ?? {}),
          buyerTin,
        },
        tx,
      );
      if (sale.paidCents > 0) {
        await tx.insert(orderPayments).values({ organizationId: orgId, sourceType: "sale", sourceId: sale.id, amountCents: sale.paidCents, method: (sale.paymentMethod || "cash").slice(0, 30), reference: optionalString(body.paymentReference, 80), note: "Paid at sale", recordedBy: session.user.id });
      }

      await tx.insert(saleItems).values(
        priced.map((line) => ({
          saleId: sale.id,
          productId: line.productId,
          productName: line.productName,
          quantity: line.quantity,
          unitPriceCents: line.unitPriceCents,
          unitCostCents: line.unitCostCents,
          lineTotalCents: line.quantity * line.unitPriceCents,
        })),
      );

      // Paid and pending sales both hold stock; refunds do not.
      if (status !== "refunded") {
        await applyStockDeltas(
          tx,
          orgId,
          priced.map((line) => ({ productId: line.productId, quantity: -line.quantity })),
        );
      }
      return sale;
    });

    await logActivity(
      orgId,
      session.user.id,
      session.user.name,
      "created",
      "sale",
      `Recorded sale ${created.reference} for ${formatMoney(created.totalCents, session.org.currency)}`,
    );

    // Tax receipt (RRA EBM) for a paid sale, when the company has them on. A
    // receipt that fails to sign never undoes the sale: it can be retried.
    let taxReceipt: { id: string; number: number; type: string; status: string; lastError: string | null } | null = null;
    if (created.status === "paid") {
      const cfg = await ebmSettings(orgId);
      if (cfg.mode !== "off") {
        const r = await issueTaxReceipt(orgId, created.id, "sale", { customerTin: body.customerTin }).catch(() => null);
        if (r) taxReceipt = { id: encodeId("receipt", r.id), number: r.number, type: r.receiptType, status: r.status, lastError: r.lastError };
      }
    }

    const items = await db.select().from(saleItems).where(eq(saleItems.saleId, created.id));
    const [full] = await db
      .select()
      .from(sales)
      .where(and(eq(sales.id, created.id), eq(sales.organizationId, orgId)))
      .limit(1);
    return NextResponse.json({ sale: { ...full, docId: encodeId("sale", full.id) }, items, taxReceipt }, { status: 201 });
  } catch (error) {
    // Two copies of one offline sale raced each other: answer with the one that won.
    if (clientRef && orgIdForRetry && isUniqueViolation(error)) {
      const already = await existingByClientRef(orgIdForRetry, clientRef).catch(() => null);
      if (already) return already;
    }
    return jsonError(error);
  }
}
