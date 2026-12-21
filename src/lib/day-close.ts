/**
 * Day closing (Z reports) and the month / quarter / year reports built on the
 * same numbers. Server-only.
 *
 * A Z report covers the money taken since the previous close: (openedAt, closedAt].
 * Its numbers are frozen when it's saved, and sales up to closedAt are locked
 * (no edits or deletes), so a closed day can never change afterwards. A refund
 * of an old sale counts on the day it is made (sales.refundedAt).
 *
 * Calendar reports are computed straight from the records for the dates asked,
 * which matches the Z reports because closed records can't change.
 */
import { and, asc, desc, eq, gt, gte, lt, lte, or, isNull } from "drizzle-orm";
import { expenseCategoryLabel } from "@/lib/expenses";
import { db } from "@/db";
import { dayClosings, expenses, orderPayments, sales, type DayClosing } from "@/db/schema";
import { insertReturning } from "@/db/crud";
import { ApiError, isUniqueViolation } from "@/lib/api-helpers";
import { zonedParts, zonedTimeToMs } from "@/lib/format";

export const MONEY_METHODS = ["cash", "mobile_money", "card", "bank", "other"] as const;
export type MoneyMethod = (typeof MONEY_METHODS)[number];
export const MONEY_METHOD_LABELS: Record<MoneyMethod, string> = {
  cash: "Cash",
  mobile_money: "Mobile money",
  card: "Card",
  bank: "Bank",
  other: "Other",
};

/** Sale/payment method values seen in the app → the five report buckets. */
export function moneyMethod(value: string | null | undefined): MoneyMethod {
  const v = String(value ?? "").toLowerCase();
  if (v === "cash") return "cash";
  if (v === "mobile_money" || v === "wallet" || v === "momo" || v === "mtn_momo") return "mobile_money";
  if (v === "card") return "card";
  if (v === "bank" || v === "bank_transfer") return "bank";
  return "other";
}

type ByMethod = Record<MoneyMethod, number>;
const emptyMethods = (): ByMethod => ({ cash: 0, mobile_money: 0, card: 0, bank: 0, other: 0 });

export type TaxBand = { ratePercent: number; taxableCents: number; taxCents: number; sales: number };

/** Everything a Z/X report shows, for one period. */
export type PeriodTotals = {
  from: string | null;
  to: string;
  salesCount: number;
  grossCents: number;
  discountCents: number;
  taxCents: number;
  refundsCount: number;
  refundsCents: number;
  netSalesCents: number;
  /** Sales in the period still not fully paid (customer credit). */
  creditCents: number;
  /** Money actually received in the period, by method (sales + hire payments). */
  received: ByMethod;
  receivedTotalCents: number;
  /** Of which: vehicle-hire payments. */
  hireReceivedCents: number;
  /** Money given back for refunds in the period, by method. */
  refundedMoney: ByMethod;
  taxBands: TaxBand[];
  firstReference: string | null;
  lastReference: string | null;
  /** Money spent in the period (not voided), by method and by category. */
  expensesCents: number;
  expensesCount: number;
  expensesByMethod: ByMethod;
  expensesByCategory: Array<{ id: string; label: string; cents: number }>;
  /** Profit and loss: sales without tax, less the cost of the goods sold, less expenses. */
  revenueExTaxCents: number;
  costOfSalesCents: number;
  grossProfitCents: number;
  profitCents: number;
};

function rateOf(row: { subtotalCents: number; discountCents: number; taxCents: number }) {
  const base = row.subtotalCents - row.discountCents;
  if (base <= 0 || row.taxCents <= 0) return 0;
  // Worked out from rounded cents, so 18% can come out as 17.98%: snap to the nearest 0.5%.
  return Math.round((row.taxCents / base) * 200) / 2;
}

/** Numbers for the period (from, to]. `from` null = from the very beginning. */
export async function computePeriod(orgId: number, from: Date | null, to: Date): Promise<PeriodTotals> {
  const inPeriod = (col: typeof sales.soldAt | typeof orderPayments.createdAt) =>
    from ? and(gt(col, from), lte(col, to)) : lte(col, to);

  const [saleRows, refundRows, paymentRows, expenseRows] = await Promise.all([
    db
      .select({
        reference: sales.reference,
        status: sales.status,
        subtotalCents: sales.subtotalCents,
        discountCents: sales.discountCents,
        taxCents: sales.taxCents,
        totalCents: sales.totalCents,
        paidCents: sales.paidCents,
        costCents: sales.costCents,
      })
      .from(sales)
      .where(and(eq(sales.organizationId, orgId), inPeriod(sales.soldAt)))
      .orderBy(asc(sales.soldAt), asc(sales.id)),
    // Refunds count on the day they happen; older refunds without a date fall on the sale day.
    db
      .select({ totalCents: sales.totalCents, paidCents: sales.paidCents, paymentMethod: sales.paymentMethod, taxCents: sales.taxCents, costCents: sales.costCents })
      .from(sales)
      .where(
        and(
          eq(sales.organizationId, orgId),
          eq(sales.status, "refunded"),
          or(
            from ? and(gt(sales.refundedAt, from), lte(sales.refundedAt, to)) : lte(sales.refundedAt, to),
            and(isNull(sales.refundedAt), inPeriod(sales.soldAt)),
          ),
        ),
      ),
    db
      .select({ amountCents: orderPayments.amountCents, method: orderPayments.method, sourceType: orderPayments.sourceType })
      .from(orderPayments)
      .where(and(eq(orderPayments.organizationId, orgId), inPeriod(orderPayments.createdAt))),
    db
      .select({ amountCents: expenses.amountCents, paymentMethod: expenses.paymentMethod, category: expenses.category })
      .from(expenses)
      .where(and(eq(expenses.organizationId, orgId), isNull(expenses.voidedAt), from ? and(gt(expenses.spentAt, from), lte(expenses.spentAt, to)) : lte(expenses.spentAt, to))),
  ]);

  const totals: PeriodTotals = {
    from: from ? from.toISOString() : null,
    to: to.toISOString(),
    salesCount: saleRows.length,
    grossCents: 0,
    discountCents: 0,
    taxCents: 0,
    refundsCount: refundRows.length,
    refundsCents: 0,
    netSalesCents: 0,
    creditCents: 0,
    received: emptyMethods(),
    receivedTotalCents: 0,
    hireReceivedCents: 0,
    refundedMoney: emptyMethods(),
    taxBands: [],
    firstReference: saleRows[0]?.reference ?? null,
    lastReference: saleRows.at(-1)?.reference ?? null,
    expensesCents: 0,
    expensesCount: expenseRows.length,
    expensesByMethod: emptyMethods(),
    expensesByCategory: [],
    revenueExTaxCents: 0,
    costOfSalesCents: 0,
    grossProfitCents: 0,
    profitCents: 0,
  };

  const bands = new Map<number, TaxBand>();
  for (const row of saleRows) {
    totals.grossCents += row.totalCents;
    totals.discountCents += row.discountCents;
    totals.taxCents += row.taxCents;
    if (row.status !== "refunded") totals.creditCents += Math.max(row.totalCents - row.paidCents, 0);
    const rate = rateOf(row);
    const band = bands.get(rate) ?? { ratePercent: rate, taxableCents: 0, taxCents: 0, sales: 0 };
    band.taxableCents += row.totalCents - row.taxCents;
    band.taxCents += row.taxCents;
    band.sales += 1;
    bands.set(rate, band);
  }
  totals.taxBands = [...bands.values()].sort((a, b) => b.ratePercent - a.ratePercent);

  let refundTax = 0;
  for (const row of saleRows) totals.costOfSalesCents += row.costCents;
  for (const row of refundRows) {
    totals.refundsCents += row.totalCents;
    totals.refundedMoney[moneyMethod(row.paymentMethod)] += row.paidCents;
    refundTax += row.taxCents;
    // Refunded goods go back on the shelf: their cost leaves the period's cost of sales.
    totals.costOfSalesCents -= row.costCents;
  }
  totals.netSalesCents = totals.grossCents - totals.refundsCents;

  const byCategory = new Map<string, number>();
  for (const row of expenseRows) {
    totals.expensesCents += row.amountCents;
    totals.expensesByMethod[moneyMethod(row.paymentMethod)] += row.amountCents;
    byCategory.set(row.category, (byCategory.get(row.category) ?? 0) + row.amountCents);
  }
  totals.expensesByCategory = [...byCategory.entries()].map(([id, cents]) => ({ id, label: expenseCategoryLabel(id), cents })).sort((a, b) => b.cents - a.cents);
  totals.revenueExTaxCents = totals.netSalesCents - (totals.taxCents - refundTax);
  totals.grossProfitCents = totals.revenueExTaxCents - totals.costOfSalesCents;
  totals.profitCents = totals.grossProfitCents - totals.expensesCents;

  for (const row of paymentRows) {
    totals.received[moneyMethod(row.method)] += row.amountCents;
    totals.receivedTotalCents += row.amountCents;
    if (row.sourceType === "booking") totals.hireReceivedCents += row.amountCents;
  }
  return totals;
}

/** Cash that should be in the drawer: float + cash received − cash refunded − cash spent. */
export function cashExpected(totals: PeriodTotals, openingFloatCents: number) {
  return openingFloatCents + totals.received.cash - totals.refundedMoney.cash - (totals.expensesByMethod?.cash ?? 0);
}

export async function lastClosing(orgId: number): Promise<DayClosing | null> {
  const [row] = await db
    .select()
    .from(dayClosings)
    .where(eq(dayClosings.organizationId, orgId))
    .orderBy(desc(dayClosings.number))
    .limit(1);
  return row ?? null;
}

/** Records up to this instant are locked; null when the company never closed a day. */
export async function lockedUntil(orgId: number): Promise<{ at: Date; number: number } | null> {
  const last = await lastClosing(orgId);
  return last ? { at: last.closedAt, number: last.number } : null;
}

export function zLabel(number: number) {
  return `Z-${String(number).padStart(4, "0")}`;
}

export function businessDayOf(at: Date) {
  const p = zonedParts(at.getTime());
  return `${p.year}-${String(p.month).padStart(2, "0")}-${String(p.day).padStart(2, "0")}`;
}

/** The live X report: everything since the last close. */
export async function currentPeriod(orgId: number) {
  const last = await lastClosing(orgId);
  const now = new Date();
  const totals = await computePeriod(orgId, last?.closedAt ?? null, now);
  return { last, totals, nextNumber: (last?.number ?? 0) + 1, now };
}

export type ZTotals = PeriodTotals & {
  openingFloatCents: number;
  cashExpectedCents: number;
  cashCountedCents: number;
  differenceCents: number;
};

/** Closes the day: freezes the totals since the last close as the next Z report. */
export async function closeDay(
  orgId: number,
  user: { id: number; name: string },
  input: { openingFloatCents: number; cashCountedCents: number; note: string | null },
): Promise<DayClosing> {
  const last = await lastClosing(orgId);
  const closedAt = new Date();
  if (last && closedAt.getTime() - last.closedAt.getTime() < 1000) {
    throw new ApiError("The day was just closed. Refresh to see the Z report.", 409, "conflict");
  }
  const totals = await computePeriod(orgId, last?.closedAt ?? null, closedAt);
  const expected = cashExpected(totals, input.openingFloatCents);
  const frozen: ZTotals = {
    ...totals,
    openingFloatCents: input.openingFloatCents,
    cashExpectedCents: expected,
    cashCountedCents: input.cashCountedCents,
    differenceCents: input.cashCountedCents - expected,
  };
  try {
    return await insertReturning(dayClosings, {
      organizationId: orgId,
      number: (last?.number ?? 0) + 1,
      openedAt: last?.closedAt ?? null,
      closedAt,
      businessDay: businessDayOf(closedAt),
      closedBy: user.id,
      closedByName: user.name.slice(0, 120),
      openingFloatCents: input.openingFloatCents,
      cashExpectedCents: expected,
      cashCountedCents: input.cashCountedCents,
      differenceCents: frozen.differenceCents,
      netSalesCents: totals.netSalesCents,
      totals: JSON.stringify(frozen),
      note: input.note,
    });
  } catch (error) {
    // Two people pressed "Close day" at once: the number is unique, so only one wins.
    if (isUniqueViolation(error)) throw new ApiError("Someone else just closed the day. Refresh to see the Z report.", 409, "conflict");
    throw error;
  }
}

export function readZTotals(row: DayClosing): ZTotals {
  return JSON.parse(row.totals) as ZTotals;
}

/* ------------------------------------------------------------------ */
/* Calendar reports: month, quarter, year                              */
/* ------------------------------------------------------------------ */

export type ReportPeriod =
  | { kind: "month"; year: number; month: number }
  | { kind: "quarter"; year: number; quarter: number }
  | { kind: "year"; year: number };

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

export function periodBounds(period: ReportPeriod) {
  const firstMonth = period.kind === "month" ? period.month : period.kind === "quarter" ? (period.quarter - 1) * 3 + 1 : 1;
  const months = period.kind === "month" ? 1 : period.kind === "quarter" ? 3 : 12;
  const start = zonedTimeToMs(period.year, firstMonth, 1);
  const endMonth = firstMonth + months;
  const end = endMonth > 12 ? zonedTimeToMs(period.year + 1, endMonth - 12, 1) : zonedTimeToMs(period.year, endMonth, 1);
  const label =
    period.kind === "month"
      ? `${MONTHS[period.month - 1]} ${period.year}`
      : period.kind === "quarter"
        ? `Q${period.quarter} ${period.year} (${MONTHS[firstMonth - 1].slice(0, 3)}–${MONTHS[firstMonth + 1].slice(0, 3)})`
        : String(period.year);
  return { start: new Date(start), end: new Date(end), label, firstMonth, months };
}

export function parsePeriod(params: URLSearchParams | Record<string, string | undefined>, now = Date.now()): ReportPeriod {
  const get = (k: string) => (params instanceof URLSearchParams ? params.get(k) : params[k]) ?? undefined;
  const today = zonedParts(now);
  const year = Number(get("year")) || today.year;
  if (year < 2000 || year > today.year + 1) throw new ApiError("Choose a year between 2000 and next year.", 422, "validation");
  const kind = get("period") ?? "month";
  if (kind === "year") return { kind: "year", year };
  if (kind === "quarter") {
    const quarter = Number(get("quarter")) || Math.ceil(today.month / 3);
    if (quarter < 1 || quarter > 4) throw new ApiError("Choose a quarter from 1 to 4.", 422, "validation");
    return { kind: "quarter", year, quarter };
  }
  const month = Number(get("month")) || today.month;
  if (month < 1 || month > 12) throw new ApiError("Choose a month from 1 to 12.", 422, "validation");
  return { kind: "month", year, month };
}

export type ReportRow = {
  key: string;
  label: string;
  salesCount: number;
  grossCents: number;
  refundsCents: number;
  netSalesCents: number;
  taxCents: number;
  receivedTotalCents: number;
  received: ByMethod;
  creditCents: number;
  expensesCents: number;
  profitCents: number;
  /** Z reports closed in this row (day) or count of them (month). */
  closings: string[];
  cashDifferenceCents: number;
};

export type PeriodReport = {
  label: string;
  kind: ReportPeriod["kind"];
  from: string;
  to: string;
  totals: PeriodTotals;
  previousNetSalesCents: number;
  rows: ReportRow[];
  closings: Array<{ id: number; number: string; businessDay: string; closedByName: string | null; netSalesCents: number; differenceCents: number }>;
  cashShortCents: number;
  cashOverCents: number;
  /** Days that had sales but no Z report closed that day. */
  unclosedDays: string[];
  /** Sales after the last close (still open). */
  openSalesCount: number;
};

export async function buildReport(orgId: number, period: ReportPeriod): Promise<PeriodReport> {
  const { start, end, label, firstMonth, months } = periodBounds(period);
  const now = new Date();
  const to = end.getTime() > now.getTime() ? now : new Date(end.getTime() - 1);

  // Bucket edges: one per day for a month, one per month otherwise.
  const edges: Array<{ key: string; label: string; start: Date; end: Date }> = [];
  if (period.kind === "month") {
    for (let t = start.getTime(); t < end.getTime(); ) {
      const p = zonedParts(t);
      const next = zonedTimeToMs(p.year, p.month, p.day + 1);
      edges.push({
        key: businessDayOf(new Date(t)),
        label: new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "2-digit", month: "short", timeZone: "UTC" }).format(new Date(Date.UTC(p.year, p.month - 1, p.day))),
        start: new Date(t),
        end: new Date(next),
      });
      t = next;
    }
  } else {
    for (let i = 0; i < months; i++) {
      const m = firstMonth + i;
      const s = zonedTimeToMs(period.year, m, 1);
      const e = m + 1 > 12 ? zonedTimeToMs(period.year + 1, 1, 1) : zonedTimeToMs(period.year, m + 1, 1);
      edges.push({ key: `${period.year}-${String(m).padStart(2, "0")}`, label: MONTHS[m - 1], start: new Date(s), end: new Date(e) });
    }
  }

  const before = (d: Date) => new Date(d.getTime() - 1);
  const [totals, closingRows, last] = await Promise.all([
    computePeriod(orgId, before(start), to),
    db
      .select()
      .from(dayClosings)
      .where(and(eq(dayClosings.organizationId, orgId), gte(dayClosings.closedAt, start), lt(dayClosings.closedAt, end)))
      .orderBy(asc(dayClosings.number)),
    lastClosing(orgId),
  ]);

  // Previous period of the same length, for "vs last month/quarter/year".
  const prevStart =
    period.kind === "month"
      ? periodBounds(period.month === 1 ? { kind: "month", year: period.year - 1, month: 12 } : { kind: "month", year: period.year, month: period.month - 1 }).start
      : period.kind === "quarter"
        ? periodBounds(period.quarter === 1 ? { kind: "quarter", year: period.year - 1, quarter: 4 } : { kind: "quarter", year: period.year, quarter: period.quarter - 1 }).start
        : periodBounds({ kind: "year", year: period.year - 1 }).start;
  const previous = await computePeriod(orgId, before(prevStart), before(start));

  const rows: ReportRow[] = [];
  for (const edge of edges) {
    if (edge.start.getTime() > now.getTime()) break;
    const t = await computePeriod(orgId, before(edge.start), edge.end.getTime() > now.getTime() ? now : before(edge.end));
    const inRow = closingRows.filter((c) => c.closedAt >= edge.start && c.closedAt < edge.end);
    rows.push({
      key: edge.key,
      label: edge.label,
      salesCount: t.salesCount,
      grossCents: t.grossCents,
      refundsCents: t.refundsCents,
      netSalesCents: t.netSalesCents,
      taxCents: t.taxCents,
      receivedTotalCents: t.receivedTotalCents,
      received: t.received,
      creditCents: t.creditCents,
      expensesCents: t.expensesCents,
      profitCents: t.profitCents,
      closings: inRow.map((c) => zLabel(c.number)),
      cashDifferenceCents: inRow.reduce((sum, c) => sum + c.differenceCents, 0),
    });
  }

  const closedDays = new Set(closingRows.map((c) => c.businessDay));
  const unclosedDays =
    period.kind === "month"
      ? rows.filter((r) => r.salesCount > 0 && !closedDays.has(r.key) && r.key !== businessDayOf(now)).map((r) => r.key)
      : [];
  const openSales = await db
    .select({ id: sales.id })
    .from(sales)
    .where(and(eq(sales.organizationId, orgId), last ? gt(sales.soldAt, last.closedAt) : undefined, gte(sales.soldAt, start), lt(sales.soldAt, end)));

  return {
    label,
    kind: period.kind,
    from: start.toISOString(),
    to: end.toISOString(),
    totals,
    previousNetSalesCents: previous.netSalesCents,
    rows,
    closings: closingRows.map((c) => ({
      id: c.id,
      number: zLabel(c.number),
      businessDay: c.businessDay,
      closedByName: c.closedByName,
      netSalesCents: c.netSalesCents,
      differenceCents: c.differenceCents,
    })),
    cashShortCents: closingRows.reduce((sum, c) => sum + Math.min(c.differenceCents, 0), 0),
    cashOverCents: closingRows.reduce((sum, c) => sum + Math.max(c.differenceCents, 0), 0),
    unclosedDays,
    openSalesCount: openSales.length,
  };
}

/** CSV of a report (opens in Excel). */
export function reportCsv(report: PeriodReport, currency: string) {
  const money = (c: number) => (c / 100).toFixed(2);
  const esc = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  const head = ["Period", "Sales", "Gross", "Refunds", "Net sales", "Tax", "Received", "Cash", "Mobile money", "Card", "Bank", "Other", "Still owed", "Expenses", "Profit", "Z reports", "Cash difference"];
  const lines = [`${report.label} (${currency})`, head.join(",")];
  for (const r of report.rows) {
    lines.push(
      [r.label, String(r.salesCount), money(r.grossCents), money(r.refundsCents), money(r.netSalesCents), money(r.taxCents), money(r.receivedTotalCents),
        money(r.received.cash), money(r.received.mobile_money), money(r.received.card), money(r.received.bank), money(r.received.other),
        money(r.creditCents), money(r.expensesCents), money(r.profitCents), r.closings.join(" "), money(r.cashDifferenceCents)].map(esc).join(","),
    );
  }
  const t = report.totals;
  lines.push(
    ["Total", String(t.salesCount), money(t.grossCents), money(t.refundsCents), money(t.netSalesCents), money(t.taxCents), money(t.receivedTotalCents),
      money(t.received.cash), money(t.received.mobile_money), money(t.received.card), money(t.received.bank), money(t.received.other),
      money(t.creditCents), money(t.expensesCents), money(t.profitCents), String(report.closings.length), money(report.cashShortCents + report.cashOverCents)].map(esc).join(","),
  );
  lines.push("", "Profit and loss", `Sales without tax,${money(t.revenueExTaxCents)}`, `Cost of goods sold,${money(t.costOfSalesCents)}`, `Gross profit,${money(t.grossProfitCents)}`, `Expenses,${money(t.expensesCents)}`, `Profit,${money(t.profitCents)}`);
  if (t.expensesByCategory.length) {
    lines.push("", "Expenses by category");
    for (const c of t.expensesByCategory) lines.push([esc(c.label), money(c.cents)].join(","));
  }
  lines.push("", "Tax by rate", "Rate %,Taxable,Tax,Sales");
  for (const b of t.taxBands) lines.push([String(b.ratePercent), money(b.taxableCents), money(b.taxCents), String(b.sales)].join(","));
  return lines.join("\n") + "\n";
}

