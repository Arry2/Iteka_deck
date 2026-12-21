/**
 * Customer credit (ideni): who owes what, for how long, credit limits,
 * statements, and taking one payment that clears the oldest debts first.
 * A debt is an unpaid or part-paid counter sale, or vehicle hire not fully paid.
 * Server-only.
 */
import { and, asc, eq, inArray, ne, sql } from "drizzle-orm";
import { db } from "@/db";
import { bookings, customers, orderPayments, sales } from "@/db/schema";
import type { Executor } from "@/db/crud";
import { ApiError } from "@/lib/api-helpers";
import { formatMoney } from "@/lib/format";
import { recordPayment, type PayMethod } from "@/lib/balances";

export type OpenDebt = {
  type: "sale" | "booking";
  id: number;
  reference: string;
  date: Date;
  totalCents: number;
  paidCents: number;
  dueCents: number;
  ageDays: number;
};

export type Aging = { d0_30: number; d31_60: number; d61_90: number; d90: number };
const emptyAging = (): Aging => ({ d0_30: 0, d31_60: 0, d61_90: 0, d90: 0 });
function bucket(aging: Aging, ageDays: number, cents: number) {
  if (ageDays <= 30) aging.d0_30 += cents;
  else if (ageDays <= 60) aging.d31_60 += cents;
  else if (ageDays <= 90) aging.d61_90 += cents;
  else aging.d90 += cents;
}

const DAY = 24 * 3600_000;

/** Every open debt for the company (or one customer), oldest first. */
export async function openDebts(orgId: number, customerId?: number, exec: Executor = db): Promise<Array<OpenDebt & { customerId: number | null }>> {
  const now = Date.now();
  const saleWhere = and(
    eq(sales.organizationId, orgId),
    eq(sales.status, "pending"),
    sql`${sales.totalCents} > ${sales.paidCents}`,
    customerId ? eq(sales.customerId, customerId) : undefined,
  );
  const bookingWhere = and(
    eq(bookings.organizationId, orgId),
    ne(bookings.status, "cancelled"),
    ne(bookings.status, "request"),
    sql`${bookings.totalCents} > ${bookings.paidCents}`,
    customerId ? eq(bookings.customerId, customerId) : undefined,
  );
  const [saleRows, bookingRows] = await Promise.all([
    exec
      .select({ id: sales.id, reference: sales.reference, date: sales.soldAt, totalCents: sales.totalCents, paidCents: sales.paidCents, customerId: sales.customerId, channel: sales.channel })
      .from(sales)
      .where(saleWhere)
      .orderBy(asc(sales.soldAt), asc(sales.id)),
    exec
      .select({ id: bookings.id, reference: bookings.reference, date: bookings.startAt, totalCents: bookings.totalCents, paidCents: bookings.paidCents, customerId: bookings.customerId })
      .from(bookings)
      .where(bookingWhere)
      .orderBy(asc(bookings.startAt), asc(bookings.id)),
  ]);
  const rows = [
    // Website orders not yet delivered aren't credit; counter sales are.
    ...saleRows.filter((r) => r.channel !== "online").map((r) => ({ ...r, type: "sale" as const })),
    ...bookingRows.map((r) => ({ ...r, type: "booking" as const })),
  ];
  return rows
    .map((r) => ({
      type: r.type,
      id: r.id,
      reference: r.reference,
      date: r.date,
      totalCents: r.totalCents,
      paidCents: r.paidCents,
      dueCents: r.totalCents - r.paidCents,
      ageDays: Math.max(0, Math.floor((now - r.date.getTime()) / DAY)),
      customerId: r.customerId,
    }))
    .sort((a, b) => a.date.getTime() - b.date.getTime() || a.id - b.id);
}

export type Debtor = {
  customerId: number | null;
  name: string;
  phone: string | null;
  email: string | null;
  creditLimitCents: number | null;
  owedCents: number;
  openCount: number;
  oldestDate: string;
  oldestAgeDays: number;
  aging: Aging;
  overLimit: boolean;
  lastPaymentAt: string | null;
};

/** Customers who owe money, biggest debt first; debts with no customer are grouped as "No customer". */
export async function debtors(orgId: number) {
  const debts = await openDebts(orgId);
  const ids = [...new Set(debts.map((d) => d.customerId).filter((v): v is number => v !== null))];
  const people = ids.length
    ? await db
        .select({ id: customers.id, name: customers.name, phone: customers.phone, email: customers.email, creditLimitCents: customers.creditLimitCents })
        .from(customers)
        .where(and(eq(customers.organizationId, orgId), inArray(customers.id, ids)))
    : [];
  const byId = new Map(people.map((p) => [p.id, p]));

  // Last payment per customer, across their sales.
  const saleIds = debts.filter((d) => d.type === "sale").map((d) => d.id);
  const lastPaid = new Map<number, Date>();
  if (saleIds.length) {
    const pays = await db
      .select({ sourceId: orderPayments.sourceId, at: sql<Date>`max(${orderPayments.createdAt})` })
      .from(orderPayments)
      .where(and(eq(orderPayments.organizationId, orgId), eq(orderPayments.sourceType, "sale"), inArray(orderPayments.sourceId, saleIds)))
      .groupBy(orderPayments.sourceId);
    const saleCustomer = new Map(debts.filter((d) => d.type === "sale").map((d) => [d.id, d.customerId]));
    for (const p of pays) {
      const c = saleCustomer.get(p.sourceId);
      if (!c) continue;
      const at = new Date(p.at);
      if (!lastPaid.has(c) || at > lastPaid.get(c)!) lastPaid.set(c, at);
    }
  }

  const groups = new Map<string, Debtor>();
  for (const d of debts) {
    const key = d.customerId ? String(d.customerId) : "none";
    const person = d.customerId ? byId.get(d.customerId) : undefined;
    let g = groups.get(key);
    if (!g) {
      g = {
        customerId: d.customerId,
        name: person?.name ?? "No customer chosen",
        phone: person?.phone ?? null,
        email: person?.email ?? null,
        creditLimitCents: person?.creditLimitCents ?? null,
        owedCents: 0,
        openCount: 0,
        oldestDate: d.date.toISOString(),
        oldestAgeDays: d.ageDays,
        aging: emptyAging(),
        overLimit: false,
        lastPaymentAt: d.customerId && lastPaid.get(d.customerId) ? lastPaid.get(d.customerId)!.toISOString() : null,
      };
      groups.set(key, g);
    }
    g.owedCents += d.dueCents;
    g.openCount += 1;
    bucket(g.aging, d.ageDays, d.dueCents);
  }
  const list = [...groups.values()].map((g) => ({ ...g, overLimit: g.creditLimitCents !== null && g.owedCents > g.creditLimitCents })).sort((a, b) => b.owedCents - a.owedCents);
  const totals = { owedCents: 0, customers: list.filter((g) => g.customerId).length, aging: emptyAging(), overLimit: list.filter((g) => g.overLimit).length };
  for (const g of list) {
    totals.owedCents += g.owedCents;
    totals.aging.d0_30 += g.aging.d0_30;
    totals.aging.d31_60 += g.aging.d31_60;
    totals.aging.d61_90 += g.aging.d61_90;
    totals.aging.d90 += g.aging.d90;
  }
  return { debtors: list, totals };
}

/** How much a customer owes right now. */
export async function owedBy(orgId: number, customerId: number, exec: Executor = db) {
  const debts = await openDebts(orgId, customerId, exec);
  return debts.reduce((sum, d) => sum + d.dueCents, 0);
}

/**
 * Refuses a new debt that would take the customer over their credit limit.
 * Owners and admins can go over it on purpose (override).
 */
export async function assertCreditAllowed(
  exec: Executor,
  orgId: number,
  customerId: number | null,
  newDebtCents: number,
  opts: { override: boolean; currency: string },
) {
  if (!customerId || newDebtCents <= 0) return;
  const [person] = await exec
    .select({ name: customers.name, limit: customers.creditLimitCents })
    .from(customers)
    .where(and(eq(customers.id, customerId), eq(customers.organizationId, orgId)))
    .limit(1);
  if (!person || person.limit === null) return;
  const owed = await owedBy(orgId, customerId, exec);
  if (owed + newDebtCents <= person.limit) return;
  if (opts.override) return;
  const money = (c: number) => formatMoney(c, opts.currency);
  throw new ApiError(
    person.limit === 0
      ? `${person.name} can't buy on credit. Take the payment now, or ask an owner or admin to allow it.`
      : `${person.name} already owes ${money(owed)}. This sale would go over their credit limit of ${money(person.limit)}. Take a payment first, or ask an owner or admin to allow it.`,
    409,
    "credit_limit",
  );
}

/**
 * One payment from a customer, spread over their debts, oldest first.
 * Returns what each debt received.
 */
export async function receiveFromCustomer(
  orgId: number,
  customerId: number,
  amountCents: number,
  opts: { method: PayMethod; reference: string | null; note: string | null; recordedBy: number; currency: string },
) {
  const debts = await openDebts(orgId, customerId);
  const owed = debts.reduce((sum, d) => sum + d.dueCents, 0);
  if (owed <= 0) throw new ApiError("This customer doesn't owe anything.", 409, "nothing_owed");
  if (amountCents > owed) throw new ApiError(`That's more than they owe (${formatMoney(owed, opts.currency)}).`, 422, "too_much");
  let left = amountCents;
  const applied: Array<{ type: "sale" | "booking"; id: number; reference: string; amountCents: number; balanceCents: number }> = [];
  for (const d of debts) {
    if (left <= 0) break;
    const part = Math.min(left, d.dueCents);
    const result = await recordPayment(orgId, d.type, d.id, part, { method: opts.method, reference: opts.reference, note: opts.note ?? "Customer payment", recordedBy: opts.recordedBy });
    applied.push({ type: d.type, id: d.id, reference: d.reference, amountCents: part, balanceCents: result.balanceCents });
    left -= part;
  }
  return { applied, owedBeforeCents: owed, owedAfterCents: owed - amountCents };
}

export type StatementLine = { date: string; reference: string; description: string; chargeCents: number; paymentCents: number; balanceCents: number };

/** Everything the customer bought on account and paid, with a running balance. */
export async function statement(orgId: number, customerId: number) {
  const [person] = await db.select().from(customers).where(and(eq(customers.id, customerId), eq(customers.organizationId, orgId))).limit(1);
  if (!person) throw new ApiError("Customer not found.", 404, "not_found");
  const [saleRows, bookingRows] = await Promise.all([
    db
      .select({ id: sales.id, reference: sales.reference, at: sales.soldAt, status: sales.status, totalCents: sales.totalCents, paidCents: sales.paidCents, refundedAt: sales.refundedAt, channel: sales.channel })
      .from(sales)
      .where(and(eq(sales.organizationId, orgId), eq(sales.customerId, customerId))),
    db
      .select({ id: bookings.id, reference: bookings.reference, at: bookings.startAt, status: bookings.status, totalCents: bookings.totalCents, paidCents: bookings.paidCents })
      .from(bookings)
      .where(and(eq(bookings.organizationId, orgId), eq(bookings.customerId, customerId), ne(bookings.status, "cancelled"), ne(bookings.status, "request"))),
  ]);
  const counter = saleRows.filter((s) => s.channel !== "online" || s.status !== "pending");
  const saleIds = counter.map((s) => s.id);
  const bookingIds = bookingRows.map((b) => b.id);
  const pays = [
    ...(saleIds.length
      ? await db
          .select({ sourceType: orderPayments.sourceType, sourceId: orderPayments.sourceId, amountCents: orderPayments.amountCents, method: orderPayments.method, at: orderPayments.createdAt })
          .from(orderPayments)
          .where(and(eq(orderPayments.organizationId, orgId), eq(orderPayments.sourceType, "sale"), inArray(orderPayments.sourceId, saleIds)))
      : []),
    ...(bookingIds.length
      ? await db
          .select({ sourceType: orderPayments.sourceType, sourceId: orderPayments.sourceId, amountCents: orderPayments.amountCents, method: orderPayments.method, at: orderPayments.createdAt })
          .from(orderPayments)
          .where(and(eq(orderPayments.organizationId, orgId), eq(orderPayments.sourceType, "booking"), inArray(orderPayments.sourceId, bookingIds)))
      : []),
  ];
  const refOf = new Map<string, string>([...counter.map((s) => [`sale:${s.id}`, s.reference] as const), ...bookingRows.map((b) => [`booking:${b.id}`, b.reference] as const)]);
  const methodLabel: Record<string, string> = { cash: "cash", mobile_money: "mobile money", bank: "bank", card: "card", other: "other" };
  type Entry = { at: Date; order: number; reference: string; description: string; charge: number; payment: number };
  const entries: Entry[] = [];
  for (const s of counter) {
    entries.push({ at: s.at, order: 0, reference: s.reference, description: "Sale", charge: s.totalCents, payment: 0 });
    // A refund cancels what was still owed (money already paid was given back).
    if (s.status === "refunded") entries.push({ at: s.refundedAt ?? s.at, order: 2, reference: s.reference, description: "Refunded", charge: 0, payment: s.totalCents - s.paidCents });
  }
  for (const b of bookingRows) entries.push({ at: b.at, order: 0, reference: b.reference, description: "Vehicle hire", charge: b.totalCents, payment: 0 });
  for (const p of pays) {
    entries.push({ at: p.at, order: 1, reference: refOf.get(`${p.sourceType}:${p.sourceId}`) ?? "", description: `Payment (${methodLabel[p.method] ?? p.method})`, charge: 0, payment: p.amountCents });
  }
  entries.sort((a, b) => a.at.getTime() - b.at.getTime() || a.order - b.order);
  let balance = 0;
  const lines: StatementLine[] = [];
  for (const e of entries) {
    balance += e.charge - e.payment;
    lines.push({ date: e.at.toISOString(), reference: e.reference, description: e.description, chargeCents: e.charge, paymentCents: e.payment, balanceCents: balance });
  }
  const debts = await openDebts(orgId, customerId);
  const aging = emptyAging();
  for (const d of debts) bucket(aging, d.ageDays, d.dueCents);
  return { customer: person, lines, owedCents: debts.reduce((s, d) => s + d.dueCents, 0), aging, openDebts: debts };
}
