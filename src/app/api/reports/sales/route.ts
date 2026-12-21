import { NextResponse } from "next/server";
import { and, asc, desc, eq, gt, gte, ilike, lt, or, sql, type SQL } from "drizzle-orm";
import { db } from "@/db";
import { isMySql } from "@/db/dialect";
import { customers, sales, users } from "@/db/schema";
import { ApiError, auth, jsonError, requireOrg } from "@/lib/api-helpers";
import { zonedTimeToMs } from "@/lib/format";
import { encodeId } from "@/lib/opaque-id";
import { lockedUntil, moneyMethod, zLabel } from "@/lib/day-close";

export const dynamic = "force-dynamic";

/** What people pick → how it's stored. "Part-paid" is a waiting sale with some money in. */
const SALE_STATUS_FILTERS = ["all", "paid", "waiting", "part_paid", "refunded"] as const;

function dayStart(value: string | null, label: string) {
  if (!value) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!m) throw new ApiError(`${label} must be a date like 2026-12-21.`, 422, "validation");
  return new Date(zonedTimeToMs(Number(m[1]), Number(m[2]), Number(m[3])));
}

/**
 * Sales for the report screen: ?from=YYYY-MM-DD&to=YYYY-MM-DD&status=paid|waiting|part_paid|refunded
 * &method=cash|mobile_money|card|bank|other&q=reference or customer&sort=newest|oldest|amount|amount_low
 * Returns the rows (500 at most) and totals per status for the same dates.
 */
export async function GET(request: Request) {
  try {
    const session = await auth();
    const { orgId } = requireOrg(session, { write: false });
    const params = new URL(request.url).searchParams;

    const from = dayStart(params.get("from"), "From");
    const toDay = dayStart(params.get("to"), "To");
    if (from && toDay && toDay < from) throw new ApiError("The end date is before the start date.", 422, "validation");
    const base: SQL[] = [eq(sales.organizationId, orgId)];
    if (from) base.push(gte(sales.soldAt, from));
    if (toDay) base.push(lt(sales.soldAt, new Date(toDay.getTime() + 24 * 3600_000)));

    const q = (params.get("q") ?? "").trim().slice(0, 80);
    if (q) {
      const needle = q.toLowerCase().replace(/[%_\\]/g, "\\$&");
      const like = (column: Parameters<typeof ilike>[0]) => (isMySql ? sql`lower(${column}) like ${`%${needle}%`}` : ilike(column, `%${needle}%`));
      base.push(or(like(sales.reference), like(customers.name))!);
    }

    const status = params.get("status") ?? "all";
    if (!(SALE_STATUS_FILTERS as readonly string[]).includes(status)) {
      throw new ApiError("Choose a status: paid, waiting, part-paid or refunded.", 422, "validation");
    }
    const statusFilter: Record<string, SQL | undefined> = {
      all: undefined,
      paid: eq(sales.status, "paid"),
      waiting: and(eq(sales.status, "pending"), eq(sales.paidCents, 0)),
      part_paid: and(eq(sales.status, "pending"), gt(sales.paidCents, 0)),
      refunded: eq(sales.status, "refunded"),
    };
    const method = params.get("method") ?? "all";

    const sort = params.get("sort");
    const order =
      sort === "oldest" ? [asc(sales.soldAt), asc(sales.id)]
      : sort === "amount" ? [desc(sales.totalCents), desc(sales.soldAt)]
      : sort === "amount_low" ? [asc(sales.totalCents), desc(sales.soldAt)]
      : [desc(sales.soldAt), desc(sales.id)];

    const rows = await db
      .select({
        id: sales.id,
        reference: sales.reference,
        soldAt: sales.soldAt,
        status: sales.status,
        paymentMethod: sales.paymentMethod,
        channel: sales.channel,
        totalCents: sales.totalCents,
        paidCents: sales.paidCents,
        taxCents: sales.taxCents,
        refundedAt: sales.refundedAt,
        customerName: customers.name,
        soldByName: users.name,
      })
      .from(sales)
      .leftJoin(customers, eq(customers.id, sales.customerId))
      .leftJoin(users, eq(users.id, sales.soldBy))
      .where(and(...base, statusFilter[status]))
      .orderBy(...order)
      .limit(2000);

    // Method is matched in code: sales use several spellings for the same way of paying.
    const filtered = method === "all" ? rows : rows.filter((r) => moneyMethod(r.paymentMethod) === method);

    // Counts and totals per status for the same dates and search (ignores the status tab).
    const all = status === "all" && method === "all" ? rows : await db
      .select({ status: sales.status, paidCents: sales.paidCents, totalCents: sales.totalCents, paymentMethod: sales.paymentMethod })
      .from(sales)
      .leftJoin(customers, eq(customers.id, sales.customerId))
      .where(and(...base));
    const summary = { paid: { count: 0, cents: 0 }, waiting: { count: 0, cents: 0 }, part_paid: { count: 0, cents: 0 }, refunded: { count: 0, cents: 0 } };
    for (const r of all) {
      const key = r.status === "paid" ? "paid" : r.status === "refunded" ? "refunded" : r.paidCents > 0 ? "part_paid" : "waiting";
      summary[key].count += 1;
      summary[key].cents += r.totalCents;
    }

    const lock = await lockedUntil(orgId);
    return NextResponse.json({
      sales: filtered.slice(0, 500).map((r) => ({
        ...r,
        publicId: encodeId("sale", r.id),
        statusLabel: r.status === "paid" ? "Paid" : r.status === "refunded" ? "Refunded" : r.paidCents > 0 ? "Part-paid" : "Waiting",
        method: moneyMethod(r.paymentMethod),
        dueCents: r.status === "refunded" ? 0 : Math.max(r.totalCents - r.paidCents, 0),
        closed: Boolean(lock && r.soldAt.getTime() <= lock.at.getTime()),
      })),
      total: filtered.length,
      shownCents: filtered.reduce((sum, r) => sum + (r.status === "refunded" ? 0 : r.totalCents), 0),
      summary,
      lockedUntil: lock ? { at: lock.at, label: zLabel(lock.number) } : null,
    });
  } catch (error) {
    return jsonError(error);
  }
}
