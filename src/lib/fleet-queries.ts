import "server-only";

import { and, asc, desc, eq, gte, inArray, lte } from "drizzle-orm";
import { db } from "@/db";
import { bookings, customers, invoices, shopCustomers, vehicles } from "@/db/schema";
import { phoneKey } from "@/lib/tracking";

const DAY = 86_400_000;
const HOLDING = new Set(["request", "confirmed", "active"]);

export type VehicleRow = typeof vehicles.$inferSelect;
export type BookingRow = typeof bookings.$inferSelect;

/** Fleet page: every vehicle with what it's doing now, next hire, 30-day use and this month's revenue. */
export async function getFleet(orgId: number) {
  const now = Date.now();
  const [fleet, window] = await Promise.all([
    db.select().from(vehicles).where(eq(vehicles.organizationId, orgId)).orderBy(asc(vehicles.name)),
    db
      .select()
      .from(bookings)
      .where(
        and(
          eq(bookings.organizationId, orgId),
          gte(bookings.endAt, new Date(now - 31 * DAY)),
          lte(bookings.startAt, new Date(now + 120 * DAY)),
        ),
      ),
  ]);
  const monthStart = new Date();
  monthStart.setUTCDate(1);
  monthStart.setUTCHours(0, 0, 0, 0);

  return fleet.map((vehicle) => {
    const mine = window.filter((b) => b.vehicleId === vehicle.id && b.status !== "cancelled");
    const current = mine.find((b) => HOLDING.has(b.status) && b.startAt.getTime() <= now && b.endAt.getTime() > now) ?? null;
    const next =
      mine
        .filter((b) => HOLDING.has(b.status) && b.startAt.getTime() > now)
        .sort((a, b) => a.startAt.getTime() - b.startAt.getTime())[0] ?? null;
    const from = now - 30 * DAY;
    const bookedMs = mine.reduce((sum, b) => {
      const s = Math.max(b.startAt.getTime(), from);
      const e = Math.min(b.endAt.getTime(), now);
      return e > s ? sum + (e - s) : sum;
    }, 0);
    const monthRevenueCents = mine
      .filter((b) => b.startAt.getTime() >= monthStart.getTime() && b.startAt.getTime() <= now + 0)
      .reduce((sum, b) => sum + b.totalCents, 0);
    return {
      ...vehicle,
      current: current ? { reference: current.reference, customerName: current.customerName, endAt: current.endAt, status: current.status } : null,
      next: next ? { reference: next.reference, customerName: next.customerName, startAt: next.startAt } : null,
      utilisation: Math.round((bookedMs / (30 * DAY)) * 100),
      monthRevenueCents,
    };
  });
}

export type FleetVehicle = Awaited<ReturnType<typeof getFleet>>[number];

/** Bookings page: vehicles, a ±window of bookings, customers for the picker and headline numbers. */
export async function getBookingsBoard(orgId: number) {
  const now = Date.now();
  const [fleet, rows, people] = await Promise.all([
    db.select().from(vehicles).where(eq(vehicles.organizationId, orgId)).orderBy(asc(vehicles.name)),
    db
      .select()
      .from(bookings)
      .where(
        and(
          eq(bookings.organizationId, orgId),
          gte(bookings.endAt, new Date(now - 75 * DAY)),
          lte(bookings.startAt, new Date(now + 120 * DAY)),
        ),
      )
      .orderBy(desc(bookings.startAt))
      .limit(1500),
    db
      .select({ id: customers.id, name: customers.name, phone: customers.phone, email: customers.email })
      .from(customers)
      .where(eq(customers.organizationId, orgId))
      .orderBy(asc(customers.name))
      .limit(1000),
  ]);
  // Finished hires that already have an invoice can't be re-opened.
  const finished = rows.filter((b) => b.status === "completed").map((b) => b.id);
  const invoiced = finished.length
    ? await db
        .select({ id: invoices.sourceId })
        .from(invoices)
        .where(and(eq(invoices.organizationId, orgId), eq(invoices.sourceType, "booking"), inArray(invoices.sourceId, finished)))
    : [];
  // Who sent each request: website account (email confirmed?) or guest, and finished hires on the same phone.
  const shopperIds = [...new Set(rows.map((b) => b.shopCustomerId).filter((x): x is number => Boolean(x)))];
  const [shoppers, history] = await Promise.all([
    shopperIds.length
      ? db.select({ id: shopCustomers.id, verifiedAt: shopCustomers.emailVerifiedAt }).from(shopCustomers).where(and(eq(shopCustomers.organizationId, orgId), inArray(shopCustomers.id, shopperIds)))
      : [],
    db
      .select({ id: bookings.id, phone: bookings.customerPhone })
      .from(bookings)
      .where(and(eq(bookings.organizationId, orgId), eq(bookings.status, "completed")))
      .limit(20000),
  ]);
  const verified = new Set(shoppers.filter((x) => x.verifiedAt).map((x) => x.id));
  const finishedByPhone = new Map<string, Set<number>>();
  for (const h of history) {
    const key = phoneKey(h.phone);
    if (key) finishedByPhone.set(key, (finishedByPhone.get(key) ?? new Set()).add(h.id));
  }
  const trust: Record<number, { account: boolean; verified: boolean; earlier: number }> = {};
  for (const b of rows) {
    const done = finishedByPhone.get(phoneKey(b.customerPhone));
    trust[b.id] = {
      account: Boolean(b.shopCustomerId),
      verified: Boolean(b.shopCustomerId && verified.has(b.shopCustomerId)),
      earlier: done ? done.size - (done.has(b.id) ? 1 : 0) : 0,
    };
  }
  return { vehicles: fleet, bookings: rows, customers: people, invoicedBookingIds: invoiced.map((i) => i.id), trust };
}

export type BookingsBoard = Awaited<ReturnType<typeof getBookingsBoard>>;
