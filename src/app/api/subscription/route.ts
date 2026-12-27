import { notifyOwner } from "@/lib/notify";
import { NextResponse } from "next/server";
import { randomBytes } from "node:crypto";
import { and, desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { organizations, payments, payouts, subscriptions } from "@/db/schema";
import { insertReturning, updateWhere, withTransaction } from "@/db/crud";
import {
  ApiError,
  auth,
  clientIp,
  jsonError,
  logActivity,
  rateLimit,
  readJson,
  requireManager,
} from "@/lib/api-helpers";
import { asPlanId, isPlanId, type PlanId } from "@/lib/plans";
import { activeDiscount, getPlatform, quotePlan } from "@/lib/platform";
import {
  charge,
  getMomoStatus,
  momoConfig,
  normaliseMsisdn,
  sandboxPaymentsAllowed,
  transferToOwner,
  type PaymentMethodId,
} from "@/lib/payments";
import {
  getDefaultPayoutDestination,
  getOwner,
  sendPaymentFailure,
  sendPaymentReceipt,
  sendPayoutNotification,
} from "@/lib/notifications";
import { formatMoney } from "@/lib/format";
import { periodEndFrom, setOrgPlan } from "@/lib/plan-billing";
import { normaliseRwPhone, rwfFor } from "@/lib/ussd";

export const dynamic = "force-dynamic";

type Body = {
  plan?: string;
  billingCycle?: string;
  method?: string;
  cardNumber?: string;
  cardName?: string;
  expiry?: string;
  cvc?: string;
  momoPhone?: string;
  /** Sandbox-only: the approval code the customer received on their handset. */
  momoCode?: string;
  /** Present when confirming an existing pending MoMo payment. */
  paymentId?: number | string;
  /** Pay by MoMo USSD: the transaction ID from the MoMo SMS. */
  transactionId?: string;
};

/**
 * Starts a subscription payment (card or MTN MoMo).
 *
 * Card charges complete immediately. MoMo charges return `pending` — MTN pushes
 * a prompt to the payer's handset which they must approve, then the client
 * calls back with `paymentId` + `momoCode`.
 */
export async function POST(request: Request) {
  try {
    const session = await auth();
    // Billing changes the plan for the whole organisation: owners/admins only.
    const { orgId } = requireManager(session);
    await rateLimit(`billing:${session.user.id}:${clientIp(request)}`, 20, 15 * 60_000);
    const body = await readJson<Body>(request);

    const ussd = body.method === "momo_ussd";
    const method: PaymentMethodId = body.method === "mtn_momo" ? "mtn_momo" : "card";

    /* ---------------- MoMo: confirm an existing pending payment ---------- */
    // Plan and cycle come from the stored payment, never from this request.
    if (method === "mtn_momo" && body.paymentId) {
      return await confirmMomo(orgId, session.user.id, session.user.name, session.user.email, body);
    }

    if (!isPlanId(String(body.plan))) throw new ApiError("Choose a valid plan.", 422, "validation");
    const plan = String(body.plan) as PlanId;
    const billingCycle = body.billingCycle === "yearly" ? "yearly" : "monthly";

    if (plan === "free") {
      await setOrgPlan(orgId, session.user.id, { plan: "free", status: "active", billingCycle: "monthly", currentPeriodEnd: null });
      await logActivity(orgId, session.user.id, session.user.name, "downgraded", "subscription", "Switched to the Starter plan");
      return NextResponse.json({ ok: true, plan: "free", status: "active", method, requiresApproval: false });
    }

    // Price set by the platform owner, less any discount the owner gave this company.
    const [orgRow] = await db
      .select({ discountPercent: organizations.discountPercent, discountEndsAt: organizations.discountEndsAt, discountNote: organizations.discountNote })
      .from(organizations)
      .where(eq(organizations.id, orgId))
      .limit(1);
    const quote = quotePlan((await getPlatform()).prices, plan, billingCycle, orgRow ? activeDiscount(orgRow) : null);
    const amountCents = quote.cents;
    const reference = `PAY-${randomBytes(5).toString("hex").toUpperCase()}`;

    /* ---------------- Pay by MoMo USSD: waits for the owner's approval ---- */
    if (ussd) {
      const momo = (await getPlatform()).momo;
      if (!momo.enabled) throw new ApiError("Paying by MoMo code isn't available yet. Choose another way to pay.", 409, "unavailable");
      const payer = normaliseRwPhone(String(body.momoPhone ?? ""));
      if (!payer) throw new ApiError("Enter the MoMo number you paid from, e.g. 0788123456.", 422, "validation");
      const txId = String(body.transactionId ?? "").trim().replace(/\s+/g, "");
      if (!/^[A-Za-z0-9.-]{6,30}$/.test(txId)) {
        throw new ApiError("Enter the transaction ID from your MoMo SMS (6 to 30 letters or digits).", 422, "validation");
      }
      // The same MoMo transaction can't pay for two plans.
      const [used] = await db
        .select({ id: payments.id, status: payments.status })
        .from(payments)
        .where(and(eq(payments.method, "momo_ussd"), eq(payments.providerReference, txId)))
        .limit(1);
      if (used && used.status !== "rejected") {
        throw new ApiError("This MoMo transaction ID was already sent. Check it, or contact Itekadeck support.", 409, "duplicate");
      }
      const rwf = rwfFor(amountCents, momo.usdRate);
      const payment = await insertReturning(payments, {
        organizationId: orgId,
        userId: session.user.id,
        plan,
        billingCycle,
        amountCents,
        status: "pending_review",
        method: "momo_ussd",
        payerPhone: payer,
        reference,
        provider: "momo_ussd",
        providerReference: txId,
        localAmount: `${rwf.toLocaleString("en-US")} RWF`,
      });
      await logActivity(orgId, session.user.id, session.user.name, "submitted", "payment", `Sent MoMo payment ${txId} for the ${plan} plan (${billingCycle}); waiting for approval`);
      await notifyOwner({ kind: "plan_payment", title: "Plan payment waiting for approval", body: `${session.org.name}: ${plan} plan, ${payment.localAmount}, ID ${txId}`, link: "/dashboard/admin" });
      return NextResponse.json(
        {
          ok: true,
          status: "pending_review",
          requiresApproval: false,
          paymentId: payment.id,
          reference,
          amountCents,
          localAmount: payment.localAmount,
          message: "Thanks! Itekadeck will check your MoMo payment and switch on your plan, usually within a few hours.",
        },
        { status: 201 },
      );
    }

    /* ---------------- Initiate the charge ------------------------------- */
    const chargeResult = await charge({
      method,
      amountCents,
      currency: "USD",
      reference,
      description: `Itekadeck ${plan} plan (${billingCycle})`,
      customerName: session.user.name,
      customerEmail: session.user.email,
      card:
        method === "card"
          ? {
              number: String(body.cardNumber ?? ""),
              name: body.cardName,
              expiry: body.expiry,
              cvc: body.cvc,
            }
          : undefined,
      momo: method === "mtn_momo" ? { phone: String(body.momoPhone ?? "") } : undefined,
    });

    const phone = method === "mtn_momo" ? normaliseMsisdn(String(body.momoPhone ?? "")) : null;

    if (method === "mtn_momo" && !phone) {
      throw new ApiError("Enter a valid mobile money number (9–15 digits).", 422, "validation");
    }

    const payment = await insertReturning(payments, {
      organizationId: orgId,
      userId: session.user.id,
      plan,
      billingCycle,
      amountCents,
      status: chargeResult.status === "succeeded" ? "succeeded" : chargeResult.status === "failed" ? "failed" : "pending",
      method: method === "mtn_momo" ? "mtn_momo" : "card",
      cardLast4:
        method === "card" ? String(body.cardNumber ?? "").replace(/\D/g, "").slice(-4) || null : null,
      payerPhone: phone,
      reference,
      provider: method,
      providerReference: chargeResult.providerReference,
    });

    if (chargeResult.status === "failed") {
      await sendPaymentFailure(session.user.email, session.user.name, plan, chargeResult.message, reference);
      
      throw new ApiError(chargeResult.message, 402, "payment_failed");
    }

    if (chargeResult.status === "pending") {
      // MoMo: waiting on the customer to approve the handset prompt.
      return NextResponse.json({
        ok: true,
        status: "pending",
        requiresApproval: true,
        paymentId: payment.id,
        reference,
        providerReference: chargeResult.providerReference,
        message: chargeResult.message,
        live: chargeResult.live,
        amountCents,
      });
    }

    // Card succeeded — settle, pay out to the owner, notify both parties.
    const settled = await settlePayment({
      orgId,
      orgName: session.org.name,
      paymentId: payment.id,
      userId: session.user.id,
      userName: session.user.name,
      userEmail: session.user.email,
      plan,
      billingCycle,
      amountCents,
      reference,
      methodLabel: "Card",
      methodDetail: `card ending ${payment.cardLast4 ?? "••••"}`,
      providerReference: chargeResult.providerReference,
    });

    return NextResponse.json({
      ok: true,
      status: "succeeded",
      requiresApproval: false,
      paymentId: payment.id,
      reference,
      amountCents,
      live: chargeResult.live,
      message: chargeResult.message,
      payout: settled.payoutStatus,
      ownerNotified: settled.ownerNotified,
      receiptSent: settled.receiptSent,
    });
  } catch (error) {
    return jsonError(error);
  }
}

/* ------------------------------------------------------------------ */
/* MoMo confirmation                                                  */
/* ------------------------------------------------------------------ */

async function confirmMomo(orgId: number, userId: number, userName: string, userEmail: string, body: Body) {
  const paymentId = Number(body.paymentId);
  const [payment] = await db
    .select()
    .from(payments)
    .where(and(eq(payments.id, paymentId), eq(payments.organizationId, orgId)))
    .limit(1);
  if (!payment || payment.method !== "mtn_momo") {
    throw new ApiError("That payment could not be found.", 404, "not_found");
  }
  const plan = asPlanId(payment.plan);
  const billingCycle = payment.billingCycle === "yearly" ? "yearly" : "monthly";
  if (payment.status === "succeeded") {
    return NextResponse.json({ ok: true, status: "succeeded", requiresApproval: false, reference: payment.reference, amountCents: payment.amountCents });
  }
  if (payment.status !== "pending") {
    throw new ApiError("This payment was not completed. Start a new one.", 409, "payment_closed");
  }

  // Live: poll MTN for the real outcome. Sandbox: accept the 6-digit code.
  const live = momoConfig() !== null && Boolean(payment.providerReference) && !payment.providerReference?.startsWith("momo_sandbox_");
  let approved = false;
  let message = "Mobile money payment approved.";

  if (live) {
    const result = await getMomoStatus(payment.providerReference as string);
    approved = result.status === "succeeded";
    message = result.message;
    if (result.status === "failed") {
      await db.update(payments).set({ status: "failed" }).where(eq(payments.id, paymentId));
      await sendPaymentFailure(userEmail, userName, plan, message, payment.reference);
      throw new ApiError(message, 402, "payment_failed");
    }
  } else {
    if (!sandboxPaymentsAllowed()) {
      throw new ApiError("Mobile money payments are not configured on this server yet.", 503, "payments_unavailable");
    }
    const code = String(body.momoCode ?? "").replace(/\D/g, "");
    if (code.length !== 6) {
      throw new ApiError("Enter the 6-digit approval code sent to your handset.", 422, "validation");
    }
    // Sandbox rule: any well-formed code approves, except 000000.
    if (code === "000000") {
      await db.update(payments).set({ status: "failed" }).where(eq(payments.id, paymentId));
      await sendPaymentFailure(userEmail, userName, plan, "Mobile money payment rejected by the payer.", payment.reference);
      throw new ApiError("Payment rejected on the handset. Try again.", 402, "payment_rejected");
    }
    approved = true;
  }

  if (!approved) {
    return NextResponse.json({ ok: true, status: "pending", requiresApproval: true, paymentId, reference: payment.reference, message: "Still awaiting approval on the handset." });
  }

  // Claim the payment atomically so a double-submit cannot settle it twice.
  const claimed = await updateWhere(
    payments,
    { status: "succeeded" },
    and(eq(payments.id, paymentId), eq(payments.status, "pending")),
  );
  if (claimed !== 1) {
    return NextResponse.json({ ok: true, status: "succeeded", requiresApproval: false, reference: payment.reference, amountCents: payment.amountCents });
  }

  const [org] = await db.select({ name: organizations.name }).from(organizations).where(eq(organizations.id, orgId)).limit(1);
  const settled = await settlePayment({
    orgId,
    orgName: org?.name ?? "Organisation",
    paymentId,
    userId,
    userName,
    userEmail,
    plan,
    billingCycle,
    amountCents: payment.amountCents,
    reference: payment.reference,
    methodLabel: "MTN Mobile Money",
    methodDetail: payment.payerPhone ?? "mobile money",
    providerReference: payment.providerReference,
  });

  return NextResponse.json({
    ok: true,
    status: "succeeded",
    requiresApproval: false,
    paymentId,
    reference: payment.reference,
    amountCents: payment.amountCents,
    message,
    payout: settled.payoutStatus,
    ownerNotified: settled.ownerNotified,
    receiptSent: settled.receiptSent,
  });
}

/* ------------------------------------------------------------------ */
/* Settlement: activate plan, pay owner, email both parties           */
/* ------------------------------------------------------------------ */

async function settlePayment(input: {
  orgId: number;
  orgName: string;
  paymentId: number;
  userId: number;
  userName: string;
  userEmail: string;
  plan: "free" | "pro" | "business";
  billingCycle: "monthly" | "yearly";
  amountCents: number;
  reference: string;
  methodLabel: string;
  methodDetail: string;
  providerReference: string | null;
}) {
  // 1. Activate the subscription for the whole organisation.
  const periodEnd = periodEndFrom(input.billingCycle);
  await setOrgPlan(input.orgId, input.userId, {
    plan: input.plan,
    status: "active",
    billingCycle: input.billingCycle,
    currentPeriodEnd: periodEnd,
  });

  // 2. Move the money to the owner
  const owner = await getOwner();
  const destination = owner ? await getDefaultPayoutDestination(owner.id) : null;
  let payoutStatus = "recorded";
  let payoutReference: string | null = null;

  if (owner && destination) {
    const transfer = await transferToOwner(
      input.amountCents,
      "USD",
      input.reference,
      {
        type: destination.type,
        label: destination.label,
        detail: destination.detail,
        momoPhone: destination.momoPhone,
      },
    );
    payoutStatus = transfer.status;
    payoutReference = transfer.providerReference;

    await insertReturning(payouts, {
      organizationId: input.orgId,
      paymentId: input.paymentId,
      ownerUserId: owner.id,
      amountCents: input.amountCents,
      currency: "USD",
      method: destination.type,
      destinationLabel: destination.label,
      destinationDetail: destination.detail,
      status: transfer.status === "transferred" ? "transferred" : transfer.status === "failed" ? "failed" : "pending",
      provider: transfer.live ? "mtn_momo" : "internal",
      providerReference: transfer.providerReference,
      failureReason: transfer.status === "failed" ? transfer.message : null,
      transferredAt: transfer.status === "transferred" ? new Date() : null,
    });

    // 3. Email the owner about the transfer
    const ownerMail = await sendPayoutNotification({
      ownerEmail: owner.email,
      ownerName: owner.name,
      payerName: `${input.userName} (${input.orgName})`,
      payerEmail: input.userEmail,
      plan: input.plan,
      billingCycle: input.billingCycle,
      amountCents: input.amountCents,
      reference: input.reference,
      paymentMethod: input.methodLabel,
      destinationLabel: destination.label,
      destinationDetail: destination.detail,
      payoutStatus: transfer.status === "transferred" ? "transferred" : "recorded",
      payoutReference: transfer.providerReference,
    });

    if (ownerMail.status !== "failed") {
      await db
        .update(payouts)
        .set({ ownerNotifiedAt: new Date() })
        .where(eq(payouts.paymentId, input.paymentId));
    }
  }

  // 4. Email the confirmation receipt to the payer
  const receipt = await sendPaymentReceipt({
    to: input.userEmail,
    name: input.userName,
    plan: input.plan,
    billingCycle: input.billingCycle,
    amountCents: input.amountCents,
    reference: input.reference,
    method: input.methodLabel,
    methodDetail: input.methodDetail,
    transferredAt: new Date(),
  });

  await logActivity(
    input.orgId,
    input.userId,
    input.userName,
    "subscribed",
    "subscription",
    `Paid ${formatMoney(input.amountCents)} for the ${input.plan} plan via ${input.methodLabel}`,
  );

  return {
    payoutStatus,
    payoutReference,
    ownerNotified: Boolean(owner),
    receiptSent: receipt.status !== "failed",
  };
}

export async function DELETE() {
  try {
    const session = await auth();
    const { orgId } = requireManager(session);
    await setOrgPlan(orgId, session.user.id, { plan: "free", status: "canceled", billingCycle: "monthly", currentPeriodEnd: null });
    await logActivity(orgId, session.user.id, session.user.name, "canceled", "subscription", "Canceled subscription");
    return NextResponse.json({ ok: true, plan: "free", status: "canceled" });
  } catch (error) {
    return jsonError(error);
  }
}
