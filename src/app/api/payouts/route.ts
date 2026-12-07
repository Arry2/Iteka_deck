import { NextResponse } from "next/server";
import { and, desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { emailOutbox, payoutAccounts, payouts, payments } from "@/db/schema";
import { insertReturning } from "@/db/crud";
import {
  ApiError,
  assertOwner,
  auth,
  jsonError,
  readJson,
  toInt,
} from "@/lib/api-helpers";
import { mailerMode } from "@/lib/mailer";
import { providerStatuses } from "@/lib/payments";

export const dynamic = "force-dynamic";

/** Owner console: payouts, payout destinations and the email outbox. */
export async function GET() {
  try {
    const session = await auth();
    assertOwner(session);

    const [payoutRows, accounts, outbox, paymentRows] = await Promise.all([
      db
        .select({
          id: payouts.id,
          amountCents: payouts.amountCents,
          currency: payouts.currency,
          method: payouts.method,
          destinationLabel: payouts.destinationLabel,
          destinationDetail: payouts.destinationDetail,
          status: payouts.status,
          provider: payouts.provider,
          providerReference: payouts.providerReference,
          ownerNotifiedAt: payouts.ownerNotifiedAt,
          transferredAt: payouts.transferredAt,
          createdAt: payouts.createdAt,
          payerPhone: payments.payerPhone,
          paymentReference: payments.reference,
        })
        .from(payouts)
        .leftJoin(payments, eq(payments.id, payouts.paymentId))
        .orderBy(desc(payouts.createdAt))
        .limit(100),
      db.select().from(payoutAccounts).where(eq(payoutAccounts.ownerUserId, session.user.id)).orderBy(desc(payoutAccounts.isDefault)),
      db
        .select({
          id: emailOutbox.id,
          toEmail: emailOutbox.toEmail,
          toName: emailOutbox.toName,
          subject: emailOutbox.subject,
          template: emailOutbox.template,
          text: emailOutbox.text,
          status: emailOutbox.status,
          errorMessage: emailOutbox.errorMessage,
          createdAt: emailOutbox.createdAt,
        })
        .from(emailOutbox)
        .orderBy(desc(emailOutbox.createdAt))
        .limit(50),
      db.select({ amountCents: payments.amountCents, status: payments.status }).from(payments),
    ]);

    const succeeded = paymentRows.filter((p) => p.status === "succeeded");
    return NextResponse.json({
      payouts: payoutRows,
      accounts,
      outbox,
      mailerMode: mailerMode(),
      providers: providerStatuses(),
      totals: {
        grossCents: succeeded.reduce((sum, p) => sum + p.amountCents, 0),
        payoutCount: payoutRows.length,
        transferredCents: payoutRows
          .filter((p) => p.status === "transferred")
          .reduce((sum, p) => sum + p.amountCents, 0),
        pendingCents: payoutRows
          .filter((p) => p.status === "pending")
          .reduce((sum, p) => sum + p.amountCents, 0),
      },
    });
  } catch (error) {
    return jsonError(error);
  }
}

/** Add a payout destination (MoMo wallet or bank account). */
export async function POST(request: Request) {
  try {
    const session = await auth();
    assertOwner(session);
    const body = await readJson<Record<string, unknown>>(request);

    const type = body.type === "bank" ? "bank" : "mtn_momo";
    const label = String(body.label ?? "").trim().slice(0, 120);
    if (!label) throw new ApiError("Give this destination a label.", 422, "validation");

    let detail = "";
    if (type === "mtn_momo") {
      const phone = String(body.momoPhone ?? "").replace(/[^\d]/g, "");
      if (phone.length < 9 || phone.length > 15) {
        throw new ApiError("Enter a valid mobile money number (9–15 digits).", 422, "validation");
      }
      detail = phone;
    } else {
      const bankAccount = String(body.bankAccount ?? "").trim().slice(0, 60);
      if (!bankAccount) throw new ApiError("Enter the bank account number.", 422, "validation");
      detail = bankAccount;
    }

    const makeDefault = body.isDefault !== false;
    if (makeDefault) {
      await db.update(payoutAccounts).set({ isDefault: false }).where(eq(payoutAccounts.ownerUserId, session.user.id));
    }

    const created = await insertReturning(payoutAccounts, {
      organizationId: null,
      ownerUserId: session.user.id,
      type,
      label,
      momoPhone: type === "mtn_momo" ? detail : null,
      momoAccountName: type === "mtn_momo" ? (String(body.momoAccountName ?? "").trim().slice(0, 160) || null) : null,
      bankName: type === "bank" ? (String(body.bankName ?? "").trim().slice(0, 160) || null) : null,
      bankAccount: type === "bank" ? detail : null,
      currency: "USD",
      isDefault: makeDefault,
    });

    return NextResponse.json({ account: created }, { status: 201 });
  } catch (error) {
    return jsonError(error);
  }
}

/** Set a different default destination. */
export async function PATCH(request: Request) {
  try {
    const session = await auth();
    assertOwner(session);
    const body = await readJson<{ accountId?: number | string }>(request);
    const accountId = toInt(body.accountId, 0);
    const mine = and(eq(payoutAccounts.id, accountId), eq(payoutAccounts.ownerUserId, session.user.id));
    const [account] = await db.select().from(payoutAccounts).where(mine).limit(1);
    if (!account) throw new ApiError("Payout destination not found.", 404, "not_found");

    await db.update(payoutAccounts).set({ isDefault: false }).where(eq(payoutAccounts.ownerUserId, session.user.id));
    await db.update(payoutAccounts).set({ isDefault: true }).where(mine);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return jsonError(error);
  }
}
