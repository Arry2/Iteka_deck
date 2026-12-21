import { NextResponse } from "next/server";
import { and, asc, desc, eq, gte, ilike, inArray, lt, or, sql, type SQL } from "drizzle-orm";
import { db } from "@/db";
import { organizations, payments, users } from "@/db/schema";
import { updateWhere } from "@/db/crud";
import { isMySql } from "@/db/dialect";
import { ApiError, assertOwner, auth, jsonError, logActivity, optionalString, parseId, readJson } from "@/lib/api-helpers";
import { asPlanId } from "@/lib/plans";
import { periodEndFrom, setOrgPlan } from "@/lib/plan-billing";
import { sendPaymentReceipt } from "@/lib/notifications";
import { zonedTimeToMs } from "@/lib/format";

export const dynamic = "force-dynamic";

/** What the owner sees → stored payment statuses. */
const STATUS_FILTERS: Record<string, string[]> = {
  waiting: ["pending_review", "pending"],
  approved: ["succeeded"],
  rejected: ["rejected", "failed"],
  refunded: ["refunded"],
};

function dayStart(value: string | null, label: string) {
  if (!value) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!m) throw new ApiError(`${label} must be a date like 2026-12-21.`, 422, "validation");
  return new Date(zonedTimeToMs(Number(m[1]), Number(m[2]), Number(m[3])));
}

/**
 * Platform owner: every plan payment, newest first.
 * ?status=waiting|approved|rejected|refunded&method=momo_ussd|mtn_momo|card&from=YYYY-MM-DD&to=YYYY-MM-DD&q=…&sort=newest|oldest|amount
 */
export async function GET(request: Request) {
  try {
    assertOwner(await auth());
    const params = new URL(request.url).searchParams;
    const filters: SQL[] = [];
    const status = params.get("status") ?? "all";
    if (status !== "all") {
      const list = STATUS_FILTERS[status];
      if (!list) throw new ApiError("Choose a status: waiting, approved, rejected or refunded.", 422, "validation");
      filters.push(inArray(payments.status, list));
    }
    const method = params.get("method");
    if (method && method !== "all") filters.push(eq(payments.method, method.slice(0, 40)));
    const from = dayStart(params.get("from"), "From");
    const toDay = dayStart(params.get("to"), "To");
    if (from) filters.push(gte(payments.createdAt, from));
    if (toDay) filters.push(lt(payments.createdAt, new Date(toDay.getTime() + 24 * 3600_000)));
    if (from && toDay && toDay < from) throw new ApiError("The end date is before the start date.", 422, "validation");
    const q = (params.get("q") ?? "").trim().slice(0, 80);
    if (q) {
      const needle = q.toLowerCase().replace(/[%_\\]/g, "\\$&");
      const like = (column: Parameters<typeof ilike>[0]) => (isMySql ? sql`lower(${column}) like ${`%${needle}%`}` : ilike(column, `%${needle}%`));
      filters.push(or(like(organizations.name), like(payments.reference), like(payments.providerReference), like(payments.payerPhone))!);
    }
    const sort = params.get("sort");
    const order = sort === "oldest" ? [asc(payments.createdAt)] : sort === "amount" ? [desc(payments.amountCents), desc(payments.createdAt)] : [desc(payments.createdAt)];

    const rows = await db
      .select({
        id: payments.id,
        reference: payments.reference,
        orgId: payments.organizationId,
        orgName: organizations.name,
        userName: users.name,
        userEmail: users.email,
        plan: payments.plan,
        billingCycle: payments.billingCycle,
        amountCents: payments.amountCents,
        localAmount: payments.localAmount,
        status: payments.status,
        method: payments.method,
        payerPhone: payments.payerPhone,
        transactionId: payments.providerReference,
        reviewNote: payments.reviewNote,
        reviewedAt: payments.reviewedAt,
        createdAt: payments.createdAt,
      })
      .from(payments)
      .leftJoin(organizations, eq(organizations.id, payments.organizationId))
      .leftJoin(users, eq(users.id, payments.userId))
      .where(filters.length ? and(...filters) : undefined)
      .orderBy(...order)
      .limit(500);

    const [{ waiting }] = await db
      .select({ waiting: sql<number>`count(*)` })
      .from(payments)
      .where(inArray(payments.status, ["pending_review"]));
    const approvedCents = rows.filter((r) => r.status === "succeeded").reduce((sum, r) => sum + r.amountCents, 0);
    return NextResponse.json({ payments: rows, waitingCount: Number(waiting), approvedCents });
  } catch (error) {
    return jsonError(error);
  }
}

type Body = { id?: number | string; action?: string; note?: string };

/**
 * Platform owner reviews a MoMo USSD payment:
 * approve (switch the plan on), reject (money never arrived), refund (money sent back: plan back to Starter).
 */
export async function PATCH(request: Request) {
  try {
    const session = await auth();
    assertOwner(session);
    const body = await readJson<Body>(request);
    const id = parseId(String(body.id ?? ""), "payment id");
    const action = String(body.action ?? "");
    const note = optionalString(body.note, 240);
    if (!["approve", "reject", "refund"].includes(action)) throw new ApiError("Choose approve, reject or refund.", 422, "validation");

    const [payment] = await db.select().from(payments).where(eq(payments.id, id)).limit(1);
    if (!payment) throw new ApiError("Payment not found.", 404, "not_found");
    if (payment.method !== "momo_ussd") throw new ApiError("Only MoMo code payments are reviewed here. Card and MoMo API payments settle on their own.", 409, "conflict");

    const allowed: Record<string, string> = { approve: "pending_review", reject: "pending_review", refund: "succeeded" };
    if (payment.status !== allowed[action]) {
      const now = payment.status === "succeeded" ? "approved" : payment.status === "pending_review" ? "waiting" : payment.status;
      throw new ApiError(`This payment is ${now}, so it can't be ${action === "approve" ? "approved" : action === "reject" ? "rejected" : "refunded"}.`, 409, "conflict");
    }
    if (action === "reject" && !note) throw new ApiError("Say why you're rejecting it, e.g. \"No MoMo payment with this ID\".", 422, "validation");

    const nextStatus = action === "approve" ? "succeeded" : action === "reject" ? "rejected" : "refunded";
    // Only one review wins if the owner double-clicks or two tabs are open.
    const updated = await updateWhere(payments, { status: nextStatus, reviewNote: note, reviewedAt: new Date() }, and(eq(payments.id, id), eq(payments.status, allowed[action])));
    if (!updated) throw new ApiError("Someone just reviewed this payment. Refresh the list.", 409, "conflict");

    const plan = asPlanId(payment.plan);
    const cycle = payment.billingCycle === "yearly" ? "yearly" : "monthly";
    const [buyer] = payment.userId ? await db.select({ name: users.name, email: users.email }).from(users).where(eq(users.id, payment.userId)).limit(1) : [];
    let receiptSent = false;
    if (action === "approve") {
      await setOrgPlan(payment.organizationId, payment.userId, { plan, status: "active", billingCycle: cycle, currentPeriodEnd: periodEndFrom(cycle) });
      if (buyer) {
        receiptSent = await sendPaymentReceipt({
          to: buyer.email,
          name: buyer.name,
          plan,
          billingCycle: cycle,
          amountCents: payment.amountCents,
          reference: payment.reference,
          method: "MoMo (USSD)",
          methodDetail: `${payment.payerPhone ?? ""} · ID ${payment.providerReference ?? ""}`.trim(),
          transferredAt: new Date(),
        })
          .then(() => true)
          .catch(() => false);
      }
    } else if (action === "refund") {
      // Money went back to the payer: the company returns to Starter.
      await setOrgPlan(payment.organizationId, payment.userId, { plan: "free", status: "canceled", billingCycle: "monthly", currentPeriodEnd: null });
    }

    const verb = action === "approve" ? "approved" : action === "reject" ? "rejected" : "refunded";
    await logActivity(
      payment.organizationId,
      session.user.id,
      session.user.name,
      verb,
      "payment",
      `Itekadeck ${verb} MoMo payment ${payment.providerReference ?? payment.reference} (${payment.localAmount ?? ""}) for the ${plan} plan${note ? `: ${note}` : ""}`,
    );
    return NextResponse.json({ ok: true, id, status: nextStatus, receiptSent });
  } catch (error) {
    return jsonError(error);
  }
}
