import "server-only";

import { encodeId } from "@/lib/opaque-id";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { bookings, customers, invoices, saleItems, sales, shopCustomers, vehicles, type Invoice } from "@/db/schema";
import { insertReturning, updateWhere, withTransaction } from "@/db/crud";
import { ApiError, isUniqueViolation } from "@/lib/api-helpers";
import { applyStockDeltas } from "@/lib/inventory";
import { formatDate, formatMoney } from "@/lib/format";
import { emailParts, sendCompanyEmail } from "@/lib/notifications";
import { companyBrand, notifyCustomer, notifyStaff } from "@/lib/notify";
import { trackInvoiceUrl } from "@/lib/balances";

export type InvoiceLine = { name: string; quantity: number; unitCents: number; totalCents: number };
export type InvoiceSource = { type: "sale" | "booking"; id: number };

/** What the customer or staff see; never internal ids beyond the invoice's own. */
export function publicInvoice(inv: Invoice) {
  let lines: InvoiceLine[] = [];
  try {
    lines = JSON.parse(inv.lines) as InvoiceLine[];
  } catch {
    /* keep empty */
  }
  return {
    id: inv.id,
    /** Unguessable code for links: /shop/…/account/invoice/<docId>. */
    docId: encodeId("invoice", inv.id),
    number: inv.number,
    reference: inv.reference,
    sourceType: inv.sourceType,
    customerName: inv.customerName,
    lines,
    subtotalCents: inv.subtotalCents,
    discountCents: inv.discountCents,
    taxCents: inv.taxCents,
    totalCents: inv.totalCents,
    status: inv.status,
    confirmedBy: inv.confirmedBy,
    issuedAt: inv.issuedAt,
    refundReason: inv.refundReason,
    refundRequestedAt: inv.refundRequestedAt,
    refundedAt: inv.refundedAt,
    refundedCents: inv.refundedCents,
    refundNote: inv.refundNote,
  };
}

/** Is the service finished, so it can be confirmed and invoiced? */
export function readyToInvoice(source: InvoiceSource, status: string) {
  return source.type === "sale" ? status === "paid" : status === "completed";
}

/**
 * Issues the invoice for a delivered order or a returned vehicle. Safe to call
 * twice (even at the same moment): the second call returns the first invoice.
 * `shopCustomerId`, when given, must own the order/booking.
 */
/**
 * `by.kind === "guest"`: a customer without an account, holding the private tracking
 * link for this order/booking (the caller has already checked its signed token).
 */
export async function issueInvoice(
  orgId: number,
  source: InvoiceSource,
  by: { kind: "customer"; shopCustomerId: number } | { kind: "guest" } | { kind: "staff" },
) {
  const [existing] = await db
    .select()
    .from(invoices)
    .where(and(eq(invoices.organizationId, orgId), eq(invoices.sourceType, source.type), eq(invoices.sourceId, source.id)))
    .limit(1);
  if (existing) {
    if (by.kind === "customer" && existing.shopCustomerId !== by.shopCustomerId) throw new ApiError("Not found.", 404, "not_found");
    return { invoice: existing, created: false };
  }

  let draft: Omit<typeof invoices.$inferInsert, "organizationId" | "number" | "confirmedBy">;
  if (source.type === "sale") {
    const [sale] = await db.select().from(sales).where(and(eq(sales.id, source.id), eq(sales.organizationId, orgId))).limit(1);
    if (!sale || (by.kind === "customer" && sale.shopCustomerId !== by.shopCustomerId)) throw new ApiError("Order not found.", 404, "not_found");
    if (!readyToInvoice(source, sale.status)) {
      throw new ApiError(sale.status === "refunded" ? "This order was refunded." : "You can confirm once the order has been delivered and paid.", 409, "not_ready");
    }
    const items = await db.select().from(saleItems).where(eq(saleItems.saleId, sale.id));
    const [buyer] = sale.customerId
      ? await db.select({ name: customers.name, email: customers.email }).from(customers).where(and(eq(customers.id, sale.customerId), eq(customers.organizationId, orgId))).limit(1)
      : [];
    const shopper = sale.shopCustomerId ? await shopperOf(orgId, sale.shopCustomerId) : null;
    draft = {
      sourceType: "sale",
      sourceId: sale.id,
      reference: sale.reference,
      shopCustomerId: sale.shopCustomerId,
      customerName: shopper?.name ?? buyer?.name ?? "Customer",
      customerEmail: shopper?.email ?? buyer?.email ?? null,
      lines: JSON.stringify(items.map((i) => ({ name: i.productName, quantity: i.quantity, unitCents: i.unitPriceCents, totalCents: i.lineTotalCents }))),
      subtotalCents: sale.subtotalCents,
      discountCents: sale.discountCents,
      taxCents: sale.taxCents,
      totalCents: sale.totalCents,
    };
  } else {
    const [row] = await db
      .select({ booking: bookings, vehicle: vehicles.name })
      .from(bookings)
      .innerJoin(vehicles, eq(vehicles.id, bookings.vehicleId))
      .where(and(eq(bookings.id, source.id), eq(bookings.organizationId, orgId)))
      .limit(1);
    const b = row?.booking;
    if (!b || (by.kind === "customer" && b.shopCustomerId !== by.shopCustomerId)) throw new ApiError("Booking not found.", 404, "not_found");
    if (!readyToInvoice(source, b.status)) throw new ApiError("You can confirm once the vehicle has been returned.", 409, "not_ready");
    const shopper = b.shopCustomerId ? await shopperOf(orgId, b.shopCustomerId) : null;
    const lines: InvoiceLine[] = [
      { name: `${row.vehicle} hire · ${formatDate(b.startAt)} → ${formatDate(b.endAt)}`, quantity: b.days, unitCents: b.dailyRateCents, totalCents: b.days * b.dailyRateCents },
    ];
    if (b.driverCents) lines.push({ name: "Driver", quantity: b.days, unitCents: Math.round(b.driverCents / Math.max(1, b.days)), totalCents: b.driverCents });
    draft = {
      sourceType: "booking",
      sourceId: b.id,
      reference: b.reference,
      shopCustomerId: b.shopCustomerId,
      customerName: shopper?.name ?? b.customerName,
      customerEmail: shopper?.email ?? b.customerEmail,
      lines: JSON.stringify(lines),
      subtotalCents: b.days * b.dailyRateCents + b.driverCents,
      discountCents: b.discountCents,
      taxCents: 0,
      totalCents: b.totalCents,
    };
  }

  let invoice: Invoice;
  try {
    // Lock the order/booking and re-check it is still ready, so an invoice can't be
    // issued at the same moment a manager re-opens the hire or refunds the order.
    invoice = await withTransaction(async (tx) => {
      const table = source.type === "sale" ? sales : bookings;
      const [now] = await tx
        .select({ status: table.status })
        .from(table)
        .where(and(eq(table.id, source.id), eq(table.organizationId, orgId)))
        .limit(1)
        .for("update");
      if (!now || !readyToInvoice(source, now.status)) {
        throw new ApiError(source.type === "sale" ? "This order is no longer ready to invoice." : "This hire was re-opened, so it can't be invoiced yet.", 409, "not_ready");
      }
      return insertReturning(invoices, { ...draft, organizationId: orgId, number: `IV-${draft.reference.replace(/^INV-/, "")}`, confirmedBy: by.kind === "staff" ? "staff" : "customer" }, tx);
    });
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
    const [winner] = await db
      .select()
      .from(invoices)
      .where(and(eq(invoices.organizationId, orgId), eq(invoices.sourceType, source.type), eq(invoices.sourceId, source.id)))
      .limit(1);
    if (!winner) throw error;
    return { invoice: winner, created: false };
  }

  await announceInvoice(orgId, invoice);
  return { invoice, created: true };
}

async function shopperOf(orgId: number, id: number) {
  const [row] = await db
    .select({ name: shopCustomers.name, email: shopCustomers.email })
    .from(shopCustomers)
    .where(and(eq(shopCustomers.id, id), eq(shopCustomers.organizationId, orgId)))
    .limit(1);
  return row ?? null;
}

async function announceInvoice(orgId: number, invoice: Invoice) {
  const brand = await companyBrand(orgId);
  if (!brand) return;
  const money = (c: number) => formatMoney(c, brand.currency);
  const what = invoice.sourceType === "sale" ? "order" : "booking";
  await notifyCustomer(orgId, invoice.shopCustomerId, {
    kind: "invoice_issued",
    title: `Invoice ${invoice.number} is ready`,
    body: `Thank you for confirming your ${what} ${invoice.reference}. Total ${money(invoice.totalCents)}.`,
    link: `/shop/${brand.slug}/account?tab=invoices`,
  });
  await notifyStaff(orgId, invoice.sourceType === "sale" ? "orders" : "bookings", {
    kind: "invoice_issued",
    title: `${invoice.customerName} confirmed ${invoice.reference}`,
    body: `Invoice ${invoice.number} issued (${money(invoice.totalCents)}).`,
    link: invoice.sourceType === "sale" ? "/dashboard/sales" : "/dashboard/bookings",
  });
  if (invoice.customerEmail) {
    const lines = publicInvoice(invoice).lines;
    // Guests have no account: their email links straight to the invoice on the tracking page.
    const guestLink = trackInvoiceUrl(brand.slug, orgId, invoice.sourceType as InvoiceSource["type"], invoice.sourceId, invoice.reference);
    await sendCompanyEmail({
      organizationId: orgId,
      companyName: brand.name,
      brandColor: brand.color,
      to: invoice.customerEmail,
      toName: invoice.customerName,
      subject: `${brand.name}: invoice ${invoice.number}`,
      heading: `Your invoice ${invoice.number}`,
      template: "invoice",
      bodyHtml:
        emailParts.p(`Thank you for confirming your ${what} ${invoice.reference}. Here is your invoice.`) +
        emailParts.rows([
          ...lines.map((l): [string, string] => [`${l.quantity} × ${l.name}`, money(l.totalCents)]),
          ...(invoice.discountCents ? [["Discount", `−${money(invoice.discountCents)}`] as [string, string]] : []),
          ...(invoice.taxCents ? [["Tax", money(invoice.taxCents)] as [string, string]] : []),
          ["Total", money(invoice.totalCents)],
          ["Issued", formatDate(invoice.issuedAt)],
        ]) +
        (invoice.shopCustomerId
          ? emailParts.button("View in my account", `${brand.accountUrl}?tab=invoices`, brand.color ?? undefined)
          : emailParts.button("View your invoice", guestLink, brand.color ?? undefined)),
      text: `Invoice ${invoice.number} for ${what} ${invoice.reference}. Total ${money(invoice.totalCents)}. ${invoice.shopCustomerId ? `${brand.accountUrl}?tab=invoices` : guestLink}`,
    });
  }
}

/** Customer asks for their money back on an issued invoice. */
export async function requestRefund(orgId: number, invoiceId: number, shopCustomerId: number, reason: string) {
  const done = await updateWhere(
    invoices,
    { status: "refund_requested", refundReason: reason, refundRequestedAt: new Date() },
    and(eq(invoices.id, invoiceId), eq(invoices.organizationId, orgId), eq(invoices.shopCustomerId, shopCustomerId), eq(invoices.status, "issued")),
  );
  const [inv] = await db.select().from(invoices).where(and(eq(invoices.id, invoiceId), eq(invoices.organizationId, orgId), eq(invoices.shopCustomerId, shopCustomerId))).limit(1);
  if (!inv) throw new ApiError("Invoice not found.", 404, "not_found");
  if (inv.status !== "refund_requested" || !done) {
    throw new ApiError(inv.status === "refunded" ? "This invoice was already refunded." : "A refund is already requested.", 409, "conflict");
  }
  await notifyStaff(orgId, "refunds", {
    kind: "refund_requested",
    title: `Refund requested for ${inv.number}`,
    body: `${inv.customerName}: “${reason}”`,
    link: "/dashboard/invoices",
  });
  return inv;
}

/** Staff refund: the invoice is declined, the order's stock comes back, the customer is told. */
export async function refundInvoice(orgId: number, invoiceId: number, actor: { id: number; name: string }, input: { note: string | null; amountCents: number | null }) {
  const result = await withTransaction(async (tx) => {
    const [inv] = await tx.select().from(invoices).where(and(eq(invoices.id, invoiceId), eq(invoices.organizationId, orgId))).limit(1).for("update");
    if (!inv) throw new ApiError("Invoice not found.", 404, "not_found");
    if (inv.status === "refunded") throw new ApiError("This invoice was already refunded.", 409, "conflict");
    const amount = input.amountCents == null ? inv.totalCents : input.amountCents;
    if (amount <= 0 || amount > inv.totalCents) throw new ApiError("The refund must be more than 0 and no more than the invoice total.", 422, "validation");

    if (inv.sourceType === "sale") {
      const [sale] = await tx.select().from(sales).where(and(eq(sales.id, inv.sourceId), eq(sales.organizationId, orgId))).limit(1).for("update");
      if (sale && sale.status !== "refunded") {
        await tx.update(sales).set({ status: "refunded", refundedAt: new Date() }).where(eq(sales.id, sale.id));
        // A full refund returns the goods to stock, just like refunding the sale.
        if (amount === inv.totalCents) {
          const items = await tx.select().from(saleItems).where(eq(saleItems.saleId, sale.id));
          await applyStockDeltas(tx, orgId, items.filter((i) => i.productId).map((i) => ({ productId: i.productId as number, quantity: i.quantity })));
        }
      }
    } else {
      await tx.update(bookings).set({ paymentStatus: "refunded" }).where(and(eq(bookings.id, inv.sourceId), eq(bookings.organizationId, orgId)));
    }
    await tx
      .update(invoices)
      .set({ status: "refunded", refundedAt: new Date(), refundedCents: amount, refundNote: input.note, refundedBy: actor.id })
      .where(eq(invoices.id, inv.id));
    return { ...inv, status: "refunded", refundedAt: new Date(), refundedCents: amount, refundNote: input.note } as Invoice;
  });

  const brand = await companyBrand(orgId);
  if (brand) {
    const money = (c: number) => formatMoney(c, brand.currency);
    const body = `Invoice ${result.number} is declined and ${money(result.refundedCents)} is being refunded.${result.refundNote ? ` Note: ${result.refundNote}` : ""}`;
    await notifyCustomer(orgId, result.shopCustomerId, { kind: "invoice_refunded", title: `Refund for ${result.reference}`, body, link: `/shop/${brand.slug}/account?tab=invoices` });
    if (result.customerEmail) {
      await sendCompanyEmail({
        organizationId: orgId,
        companyName: brand.name,
        brandColor: brand.color,
        to: result.customerEmail,
        toName: result.customerName,
        subject: `${brand.name}: refund for ${result.reference}`,
        heading: "Your refund",
        template: "invoice_refunded",
        bodyHtml:
          emailParts.p(`${brand.name} has refunded your ${result.sourceType === "sale" ? "order" : "booking"} ${result.reference}. Invoice ${result.number} is now declined.`) +
          emailParts.rows([
            ["Invoice", `${result.number} (declined)`],
            ["Refunded", money(result.refundedCents)],
            ...(result.refundNote ? [["Note", result.refundNote] as [string, string]] : []),
          ]) +
          emailParts.button("View in my account", `${brand.accountUrl}?tab=invoices`, brand.color ?? undefined),
        text: `${brand.name} refunded ${money(result.refundedCents)} for ${result.reference}. Invoice ${result.number} is declined.`,
      });
    }
  }
  return result;
}

/** Staff turn down a refund request; the invoice stands. */
export async function rejectRefund(orgId: number, invoiceId: number, note: string | null) {
  const done = await updateWhere(invoices, { status: "issued", refundNote: note }, and(eq(invoices.id, invoiceId), eq(invoices.organizationId, orgId), eq(invoices.status, "refund_requested")));
  const [inv] = await db.select().from(invoices).where(and(eq(invoices.id, invoiceId), eq(invoices.organizationId, orgId))).limit(1);
  if (!inv) throw new ApiError("Invoice not found.", 404, "not_found");
  if (!done) throw new ApiError("There is no open refund request on this invoice.", 409, "conflict");
  const brand = await companyBrand(orgId);
  await notifyCustomer(orgId, inv.shopCustomerId, {
    kind: "refund_declined",
    title: `Refund request for ${inv.reference} not approved`,
    body: note ? `Reply from ${brand?.name ?? "the company"}: ${note}` : `Please contact ${brand?.name ?? "the company"} for details.`,
    link: brand ? `/shop/${brand.slug}/account?tab=invoices` : null,
  });
  return inv;
}
