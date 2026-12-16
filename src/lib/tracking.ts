import "server-only";

import { and, desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { bookings, customers, invoices, paymentProofs, saleItems, sales, vehicles } from "@/db/schema";
import { proofToken, type SourceType } from "@/lib/balances";

/**
 * Order and hire tracking for customers without an account. A visitor sees
 * one order or hire only, and only with its signed link or with its
 * reference AND the phone number used. Nothing else about the customer or the
 * company's other records is returned.
 */

export type TrackStep = { key: string; label: string; done: boolean; current: boolean };

export type TrackView = {
  kind: "order" | "booking";
  reference: string;
  firstName: string;
  placedAt: string;
  state: "open" | "done" | "stopped";
  statusLabel: string;
  statusNote: string;
  steps: TrackStep[];
  lines: string[];
  fulfilment: string | null;
  totalCents: number;
  paidCents: number;
  balanceCents: number;
  proof: { status: string; amountCents: number; reviewNote: string | null; at: string } | null;
  invoiced: boolean;
  /** Finished (delivered and paid, or vehicle returned) but not invoiced yet: the customer can confirm. */
  canConfirm: boolean;
  token: string;
  /** Hires only: pick-up and return, ISO. */
  startAt?: string;
  endAt?: string;
};

/** Last 9 digits: "+250 788 123 456", "0788123456" and "788123456" all match. */
export function phoneKey(value: unknown) {
  const digits = String(value ?? "").replace(/\D/g, "");
  return digits.length >= 7 ? digits.slice(-9) : "";
}

/** Which table a reference belongs to (hire references start with BK-). */
export const typeOfReference = (ref: string): SourceType => (ref.toUpperCase().startsWith("BK-") ? "booking" : "sale");

export const cleanReference = (raw: unknown) =>
  String(raw ?? "")
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, "")
    .slice(0, 40);

const first = (name: string | null | undefined) => (name ?? "").trim().split(/\s+/)[0] || "there";

function steps(order: string[], labels: Record<string, string>, at: string, stopped: boolean): TrackStep[] {
  const index = order.indexOf(at);
  return order.map((key, i) => ({ key, label: labels[key], done: !stopped && i < index, current: !stopped && i === index }));
}

/** Finds the order/hire a reference names in this company, or null. */
export async function findByReference(orgId: number, ref: string) {
  const type = typeOfReference(ref);
  if (type === "sale") {
    const [row] = await db
      .select({ id: sales.id, notes: sales.notes, customerPhone: customers.phone })
      .from(sales)
      .leftJoin(customers, eq(customers.id, sales.customerId))
      .where(and(eq(sales.organizationId, orgId), eq(sales.reference, ref)))
      .limit(1);
    if (!row) return null;
    // Online orders keep the phone the customer typed on their "Contact:" line.
    const contact = /Contact:[^\n]*/.exec(row.notes ?? "")?.[0] ?? "";
    const phones = [row.customerPhone, ...(contact.match(/\+?[\d ()-]{7,}/g) ?? [])].map(phoneKey).filter(Boolean);
    return { type, id: row.id, phones };
  }
  const [row] = await db
    .select({ id: bookings.id, phone: bookings.customerPhone })
    .from(bookings)
    .where(and(eq(bookings.organizationId, orgId), eq(bookings.reference, ref)))
    .limit(1);
  return row ? { type, id: row.id, phones: [phoneKey(row.phone)].filter(Boolean) } : null;
}

export async function trackView(orgId: number, type: SourceType, id: number): Promise<TrackView | null> {
  const [proof] = await db
    .select({ status: paymentProofs.status, amountCents: paymentProofs.amountCents, reviewNote: paymentProofs.reviewNote, at: paymentProofs.createdAt })
    .from(paymentProofs)
    .where(and(eq(paymentProofs.organizationId, orgId), eq(paymentProofs.sourceType, type), eq(paymentProofs.sourceId, id)))
    .orderBy(desc(paymentProofs.createdAt))
    .limit(1);
  const [invoice] = await db
    .select({ status: invoices.status })
    .from(invoices)
    .where(and(eq(invoices.organizationId, orgId), eq(invoices.sourceType, type), eq(invoices.sourceId, id)))
    .limit(1);
  const proofOut = proof ? { status: proof.status, amountCents: proof.amountCents, reviewNote: proof.reviewNote, at: proof.at.toISOString() } : null;

  if (type === "sale") {
    const [row] = await db
      .select({ s: sales, name: customers.name })
      .from(sales)
      .leftJoin(customers, eq(customers.id, sales.customerId))
      .where(and(eq(sales.id, id), eq(sales.organizationId, orgId)))
      .limit(1);
    if (!row) return null;
    const s = row.s;
    const items = await db.select({ name: saleItems.productName, qty: saleItems.quantity }).from(saleItems).where(eq(saleItems.saleId, s.id));
    const online = s.channel === "online";
    const contactName = /Contact: ([^,\n]+)/.exec(s.notes ?? "")?.[1];
    const refunded = s.status === "refunded";
    // For an online order "paid" is the delivery step; a counter sale is simply paid.
    const at = refunded ? "received" : s.status === "paid" ? (invoice ? "invoiced" : "delivered") : "received";
    const paid = refunded ? 0 : Math.min(s.paidCents, s.totalCents);
    return {
      kind: "order",
      reference: s.reference,
      firstName: first(contactName ?? row.name),
      placedAt: s.soldAt.toISOString(),
      state: refunded ? "stopped" : s.status === "paid" ? "done" : "open",
      statusLabel: refunded ? "Refunded" : s.status === "paid" ? (online ? "Delivered" : "Completed") : "Received",
      statusNote: refunded
        ? "This order was refunded."
        : s.status === "paid"
          ? online
            ? "Your order has been delivered. Thank you!"
            : "This order is complete."
          : "We have your order and will call you to arrange delivery or pick-up.",
      steps: steps(["received", "delivered", "invoiced"], { received: "Order received", delivered: online ? "Delivered" : "Completed", invoiced: "Invoice issued" }, at, refunded),
      lines: items.map((i) => `${i.qty} × ${i.name}`),
      fulfilment: s.deliveryAddress ? `Delivery to ${s.deliveryAddress}` : online ? "Pick-up" : null,
      totalCents: s.totalCents,
      paidCents: paid,
      balanceCents: refunded ? 0 : Math.max(s.totalCents - paid, 0),
      proof: proofOut,
      invoiced: Boolean(invoice && invoice.status !== "refunded"),
      canConfirm: !invoice && !refunded && s.status === "paid",
      token: proofToken(orgId, "sale", s.id),
    };
  }

  const [row] = await db
    .select({ b: bookings, vehicle: vehicles.name })
    .from(bookings)
    .innerJoin(vehicles, eq(vehicles.id, bookings.vehicleId))
    .where(and(eq(bookings.id, id), eq(bookings.organizationId, orgId)))
    .limit(1);
  if (!row) return null;
  const b = row.b;
  const cancelled = b.status === "cancelled";
  const labels: Record<string, string> = { request: "Requested", confirmed: "Confirmed", active: "On hire", completed: "Returned" };
  const notes: Record<string, string> = {
    request: "We received your request and will call you to confirm the vehicle and dates.",
    confirmed: "Your booking is confirmed. The vehicle is held for your dates.",
    active: "You have the vehicle. Enjoy the trip!",
    completed: "The vehicle was returned. Thank you!",
    cancelled: "This booking was cancelled.",
  };
  const paid = b.paymentStatus === "refunded" ? 0 : Math.min(b.paidCents, b.totalCents);
  return {
    kind: "booking",
    reference: b.reference,
    firstName: first(b.customerName),
    placedAt: b.createdAt.toISOString(),
    state: cancelled ? "stopped" : b.status === "completed" ? "done" : "open",
    statusLabel: cancelled ? "Cancelled" : labels[b.status] ?? b.status,
    statusNote: notes[b.status] ?? "",
    steps: steps(["request", "confirmed", "active", "completed"], labels, b.status, cancelled),
    lines: [`${row.vehicle}${b.withDriver ? ", with a driver" : ""}`, `${b.days} day${b.days === 1 ? "" : "s"}`],
    fulfilment: b.pickupLocation ? `Pick-up at ${b.pickupLocation}` : null,
    totalCents: b.totalCents,
    paidCents: paid,
    balanceCents: cancelled || b.paymentStatus === "refunded" ? 0 : Math.max(b.totalCents - paid, 0),
    proof: proofOut,
    invoiced: Boolean(invoice && invoice.status !== "refunded"),
    canConfirm: !invoice && b.status === "completed",
    token: proofToken(orgId, "booking", b.id),
    startAt: b.startAt.toISOString(),
    endAt: b.endAt.toISOString(),
  };
}
