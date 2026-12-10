import "server-only";

import { POWERED_BY, supportNow } from "@/lib/platform";
import { asc, desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { payoutAccounts, users } from "@/db/schema";
import { appBaseUrl, sendEmail, type EmailTemplate } from "@/lib/mailer";
import { formatMoney, formatDate, formatDateTime } from "@/lib/format";
import { PLANS, type PlanId } from "@/lib/plans";
import { escapeHtml, firstName } from "@/lib/html";

/* ------------------------------------------------------------------ */
/* Layout                                                              */
/* ------------------------------------------------------------------ */

/** Fixed on every email. Emails a company sends to its own customers carry no Itekadeck support contact. */
function poweredByLine(forCompanyCustomers: boolean) {
  const support = supportNow();
  const contact = forCompanyCustomers
    ? ""
    : ` · Support: <a href="tel:${escapeHtml(support.phone)}" style="color:#64748b;">${escapeHtml(support.phone)}</a> · <a href="mailto:${escapeHtml(support.email)}" style="color:#64748b;">${escapeHtml(support.email)}</a>`;
  return `<span style="color:#64748b;font-weight:600;">${POWERED_BY}</span>${contact}`;
}

function layout(options: { heading: string; body: string; footer?: string; accent?: string }) {
  const accent = options.accent ?? "#0f766e";
  return `<!doctype html>
<html><body style="margin:0;padding:0;background:#f8fafc;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f8fafc;padding:32px 16px;">
    <tr><td align="center">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:16px;overflow:hidden;border:1px solid #e2e8f0;">
        <tr><td style="background:${accent};padding:24px 28px;">
          <img src="${appBaseUrl()}/icons/email-logo.png" width="28" height="28" alt="" style="display:inline-block;vertical-align:middle;border:0;border-radius:8px;">
          <span style="color:#ffffff;font-weight:700;font-size:16px;margin-left:10px;vertical-align:middle;">Itekadeck</span>
        </td></tr>
        <tr><td style="padding:28px;">
          <h1 style="margin:0 0 16px;font-size:20px;line-height:1.3;color:#0f172a;">${options.heading}</h1>
          <div style="font-size:14px;line-height:1.65;color:#334155;">${options.body}</div>
        </td></tr>
        <tr><td style="padding:0 28px 24px;">
          <div style="border-top:1px solid #e2e8f0;padding-top:16px;font-size:12px;color:#94a3b8;line-height:1.6;">
            ${options.footer ?? "This is an automated message from your Itekadeck workspace."}
            <br />${poweredByLine(Boolean(options.footer?.includes("on behalf of")))}
          </div>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body></html>`;
}

function row(label: string, value: string) {
  return `<tr>
    <td style="padding:6px 0;font-size:13px;color:#64748b;width:45%;">${label}</td>
    <td style="padding:6px 0;font-size:13px;color:#0f172a;font-weight:600;text-align:right;">${escapeHtml(value)}</td>
  </tr>`;
}

function detailTable(rows: string) {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:16px 0;background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;padding:12px 16px;">${rows}</table>`;
}

/* ------------------------------------------------------------------ */
/* 1. Email verification                                               */
/* ------------------------------------------------------------------ */

export async function sendVerificationEmail(to: string, name: string, token: string) {
  const url = `${appBaseUrl()}/verify-email?token=${encodeURIComponent(token)}`;
  const subject = "Verify your email address";
  const html = layout({
    heading: `Hi ${firstName(name)}, confirm your email`,
    body: `
      <p>Verify this address to activate your Itekadeck workspace. Until then you won't be able to sign in.</p>
      <p style="margin:24px 0;">
        <a href="${url}" style="background:#0f766e;color:#ffffff;text-decoration:none;font-weight:600;font-size:14px;padding:12px 22px;border-radius:10px;display:inline-block;">Verify my email</a>
      </p>
      <p style="font-size:13px;color:#64748b;">Or paste this link into your browser:</p>
      <p style="font-size:12px;word-break:break-all;background:#f1f5f9;padding:10px;border-radius:8px;color:#475569;">${url}</p>
      <p style="font-size:13px;color:#64748b;">This link expires in 24 hours.</p>`,
    footer: "Didn't create an Itekadeck account? You can ignore this email.",
  });
  return sendEmail({
    to,
    toName: name,
    subject,
    template: "verify_email",
    html,
    text: `Hi ${name}, verify your email to activate your Itekadeck workspace: ${url}\n\nThis link expires in 24 hours.`,
  });
}

/* ------------------------------------------------------------------ */
/* 2. Payment receipt (confirmation to the payer)                      */
/* ------------------------------------------------------------------ */

export type ReceiptInput = {
  to: string;
  name: string;
  plan: PlanId;
  billingCycle: "monthly" | "yearly";
  amountCents: number;
  reference: string;
  method: string;
  methodDetail: string;
  transferredAt: Date;
};

export async function sendPaymentReceipt(input: ReceiptInput) {
  const plan = PLANS[input.plan];
  const subject = `Payment confirmed — ${plan.name} plan`;
  const html = layout({
    heading: "Payment confirmed ✓",
    accent: "#059669",
    body: `
      <p>Thanks ${firstName(input.name)}, your payment went through and your <strong>${plan.name}</strong> plan is now active.</p>
      ${detailTable(
        row("Plan", plan.name) +
          row("Billing", input.billingCycle === "yearly" ? "Yearly" : "Monthly") +
          row("Amount paid", formatMoney(input.amountCents)) +
          row("Payment method", input.method) +
          row("Account", input.methodDetail) +
          row("Receipt reference", input.reference) +
          row("Confirmed", formatDate(input.transferredAt)),
      )}
      <p>You now have access to${plan.modules.purchases ? " purchase orders," : ""} ${
        plan.modules.stockAdjustments ? " stock adjustments," : ""
      } reports and ${plan.limits.users} seat${plan.limits.users > 1 ? "s" : ""}.</p>
      <p style="margin:24px 0;">
        <a href="${appBaseUrl()}/dashboard" style="background:#059669;color:#ffffff;text-decoration:none;font-weight:600;font-size:14px;padding:12px 22px;border-radius:10px;display:inline-block;">Open my dashboard</a>
      </p>`,
    footer: `Keep this receipt for your records. Reference ${input.reference}.`,
  });
  return sendEmail({
    to: input.to,
    toName: input.name,
    subject,
    template: "payment_receipt",
    html,
    text: `Payment confirmed. ${plan.name} plan (${input.billingCycle}) — ${formatMoney(
      input.amountCents,
    )} paid via ${input.method}. Reference ${input.reference}. Your plan is now active.`,
  });
}

/* ------------------------------------------------------------------ */
/* 3. Payout notification (to the owner)                               */
/* ------------------------------------------------------------------ */

export type PayoutNotificationInput = {
  ownerEmail: string;
  ownerName: string;
  payerName: string;
  payerEmail: string;
  plan: PlanId;
  billingCycle: "monthly" | "yearly";
  amountCents: number;
  reference: string;
  paymentMethod: string;
  destinationLabel: string;
  destinationDetail: string;
  payoutStatus: string;
  payoutReference: string | null;
};

export async function sendPayoutNotification(input: PayoutNotificationInput) {
  const plan = PLANS[input.plan];
  const subject = `💰 ${formatMoney(input.amountCents)} received — ${plan.name} plan`;
  const html = layout({
    heading: "You've received a payment",
    accent: "#0f766e",
    body: `
      <p><strong>${escapeHtml(input.payerName)}</strong> just paid for the <strong>${plan.name}</strong> plan.</p>
      ${detailTable(
        row("Amount", formatMoney(input.amountCents)) +
          row("Payer", input.payerName) +
          row("Payer email", input.payerEmail) +
          row("Paid via", input.paymentMethod) +
          row("Payment ref", input.reference) +
          row("Destination", input.destinationLabel) +
          row("Destination detail", input.destinationDetail) +
          row("Transfer status", input.payoutStatus) +
          (input.payoutReference ? row("Transfer ref", input.payoutReference) : ""),
      )}
      <p style="font-size:13px;color:#64748b;">
        ${
          input.payoutStatus === "transferred"
            ? "The funds have been transferred to your account."
            : "The funds are recorded against your account and settle on your next payout run."
        }
      </p>
      <p style="margin:24px 0;">
        <a href="${appBaseUrl()}/dashboard/payouts" style="background:#0f766e;color:#ffffff;text-decoration:none;font-weight:600;font-size:14px;padding:12px 22px;border-radius:10px;display:inline-block;">View payouts</a>
      </p>`,
    footer: "You receive this because you are the Itekadeck platform owner.",
  });
  return sendEmail({
    to: input.ownerEmail,
    toName: input.ownerName,
    subject,
    template: "payout_notification",
    html,
    text: `Payment received: ${formatMoney(input.amountCents)} from ${input.payerName} (${input.payerEmail}) for the ${plan.name} plan. Paid via ${input.paymentMethod}. Destination: ${input.destinationLabel} (${input.destinationDetail}). Transfer status: ${input.payoutStatus}. Reference ${input.reference}.`,
  });
}

/* ------------------------------------------------------------------ */
/* 4. Payment failed                                                   */
/* ------------------------------------------------------------------ */

export async function sendPaymentFailure(to: string, name: string, plan: PlanId, reason: string, reference: string) {
  const subject = `Payment failed — ${PLANS[plan].name} plan`;
  const html = layout({
    heading: "Your payment didn't go through",
    accent: "#e11d48",
    body: `
      <p>Hi ${firstName(name)}, we couldn't process your payment for the <strong>${PLANS[plan].name}</strong> plan.</p>
      ${detailTable(row("Reason", reason) + row("Reference", reference))}
      <p>No money has left your account. You can try again with a different card or mobile money number.</p>
      <p style="margin:24px 0;">
        <a href="${appBaseUrl()}/dashboard/subscription" style="background:#0f766e;color:#ffffff;text-decoration:none;font-weight:600;font-size:14px;padding:12px 22px;border-radius:10px;display:inline-block;">Try again</a>
      </p>`,
    footer: "If you keep seeing this, contact your bank or try another payment method.",
  });
  return sendEmail({ to, toName: name, subject, template: "payment_failed", html, text: `Payment failed for the ${PLANS[plan].name} plan. Reason: ${reason}. Reference ${reference}.` });
}

/* ------------------------------------------------------------------ */
/* 5. Password reset                                                   */
/* ------------------------------------------------------------------ */

export async function sendPasswordResetEmail(to: string, name: string, token: string) {
  const url = `${appBaseUrl()}/reset-password?token=${encodeURIComponent(token)}`;
  const html = layout({
    heading: `Reset your password`,
    body: `
      <p>Hi ${firstName(name)}, we received a request to reset the password for your Itekadeck account.</p>
      <p style="margin:24px 0;">
        <a href="${url}" style="background:#0f766e;color:#ffffff;text-decoration:none;font-weight:600;font-size:14px;padding:12px 22px;border-radius:10px;display:inline-block;">Choose a new password</a>
      </p>
      <p style="font-size:13px;color:#64748b;">Or paste this link into your browser:</p>
      <p style="font-size:12px;word-break:break-all;background:#f1f5f9;padding:10px;border-radius:8px;color:#475569;">${url}</p>
      <p style="font-size:13px;color:#64748b;">This link expires in 1 hour and can be used once.</p>`,
    footer: "Didn't ask for this? You can ignore this email — your password stays the same.",
  });
  return sendEmail({
    to,
    toName: name,
    subject: "Reset your Itekadeck password",
    template: "password_reset",
    html,
    text: `Hi ${name}, reset your Itekadeck password here (valid for 1 hour): ${url}\n\nIf you didn't request this, ignore this email.`,
  });
}

/* ------------------------------------------------------------------ */
/* 6. Team invitations                                                 */
/* ------------------------------------------------------------------ */

export async function sendTeamInvite(input: {
  to: string;
  name: string;
  inviterName: string;
  organizationName: string;
  organizationId: number;
  role: string;
  /** Present for brand-new accounts: link to set a password. */
  token: string | null;
}) {
  const url = input.token
    ? `${appBaseUrl()}/reset-password?token=${encodeURIComponent(input.token)}&invite=1`
    : `${appBaseUrl()}/login`;
  const org = escapeHtml(input.organizationName);
  const html = layout({
    heading: `You've been added to ${org}`,
    body: `
      <p>Hi ${firstName(input.name)}, <strong>${escapeHtml(input.inviterName)}</strong> added you to
      <strong>${org}</strong> on Itekadeck as <strong>${escapeHtml(input.role)}</strong>.</p>
      <p style="margin:24px 0;">
        <a href="${url}" style="background:#0f766e;color:#ffffff;text-decoration:none;font-weight:600;font-size:14px;padding:12px 22px;border-radius:10px;display:inline-block;">${
          input.token ? "Set my password" : "Sign in"
        }</a>
      </p>
      ${
        input.token
          ? `<p style="font-size:13px;color:#64748b;">This link expires in 7 days. After setting your password you can sign in with ${escapeHtml(input.to)}.</p>`
          : `<p style="font-size:13px;color:#64748b;">Use the organisation switcher in the sidebar to open ${org}.</p>`
      }`,
    footer: "Not expecting this? You can ignore this email.",
  });
  return sendEmail({
    to: input.to,
    toName: input.name,
    organizationId: input.organizationId,
    subject: `${input.inviterName} added you to ${input.organizationName} on Itekadeck`,
    template: "team_invite",
    html,
    text: `${input.inviterName} added you to ${input.organizationName} on Itekadeck as ${input.role}. ${
      input.token ? `Set your password (valid 7 days): ${url}` : `Sign in: ${url}`
    }`,
  });
}

/* ------------------------------------------------------------------ */
/* 7. Security alerts                                                  */
/* ------------------------------------------------------------------ */

export async function sendSecurityAlert(input: {
  to: string;
  name: string;
  kind:
    | "new_sign_in"
    | "two_factor_enabled"
    | "two_factor_disabled"
    | "password_changed"
    | "recovery_code_used"
    | "account_locked";
  ip: string;
  device: string;
  when: Date;
}) {
  const titles: Record<typeof input.kind, string> = {
    new_sign_in: "New sign-in to your Itekadeck account",
    two_factor_enabled: "Two-factor authentication turned on",
    two_factor_disabled: "Two-factor authentication turned off",
    password_changed: "Your Itekadeck password was changed",
    recovery_code_used: "A recovery code was used to sign in",
    account_locked: "Sign-ins to your Itekadeck account were paused",
  };
  const intro: Record<typeof input.kind, string> = {
    new_sign_in: "Your account was just signed in to from a device or network we haven't seen before.",
    two_factor_enabled: "Two-factor authentication is now protecting your account.",
    two_factor_disabled: "Two-factor authentication was switched off for your account.",
    password_changed: "The password for your account was just changed.",
    recovery_code_used: "One of your recovery codes was just used to sign in. Each code works only once.",
    account_locked:
      "There were too many wrong passwords for your account, so password sign-ins are paused for 15 minutes. The last attempt came from the device below.",
  };
  const resetUrl = `${appBaseUrl()}/forgot-password`;
  const html = layout({
    heading: titles[input.kind],
    body: `
      <p>Hi ${firstName(input.name)}, ${escapeHtml(intro[input.kind])}</p>
      <table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;margin:16px 0;border-top:1px solid #e2e8f0;">
        ${row("When", input.when.toUTCString())}
        ${row("Device", input.device)}
        ${row("IP address", input.ip)}
      </table>
      <p><strong>Was this you?</strong> Then there's nothing to do.</p>
      <p>If not, <a href="${resetUrl}" style="color:#0f766e;font-weight:600;">reset your password now</a> and turn on two-factor authentication in Settings.</p>`,
    footer: "Security notifications can't be switched off.",
  });
  return sendEmail({
    to: input.to,
    toName: input.name,
    subject: titles[input.kind],
    template: "security_alert",
    html,
    text: `${titles[input.kind]}. ${intro[input.kind]} When: ${input.when.toUTCString()}. Device: ${input.device}. IP: ${input.ip}. If this wasn't you, reset your password: ${resetUrl}`,
  });
}

/* ------------------------------------------------------------------ */
/* Owner lookup helper                                                 */
/* ------------------------------------------------------------------ */

/** The platform owner — the single recipient of payout notifications. */
export async function getOwner() {
  const [owner] = await db
    .select({ id: users.id, name: users.name, email: users.email })
    .from(users)
    .where(eq(users.role, "owner"))
    .orderBy(asc(users.id))
    .limit(1);
  return owner ?? null;
}

function toDestination(account: typeof payoutAccounts.$inferSelect) {
  return {
    id: account.id as number | null,
    type: account.type === "bank" ? ("bank" as const) : ("mtn_momo" as const),
    label: account.label,
    detail: account.type === "mtn_momo" ? (account.momoPhone ?? "") : (account.bankAccount ?? ""),
    momoPhone: account.momoPhone,
  };
}

/** The platform owner's default payout destination, with a sensible fallback. */
export async function getDefaultPayoutDestination(ownerUserId: number) {
  const [account] = await db
    .select()
    .from(payoutAccounts)
    .where(eq(payoutAccounts.ownerUserId, ownerUserId))
    .orderBy(desc(payoutAccounts.isDefault), asc(payoutAccounts.id))
    .limit(1);
  if (account) return toDestination(account);
  return {
    id: null,
    type: "mtn_momo" as const,
    label: "Owner payout account (not configured)",
    detail: "not configured",
    momoPhone: null,
  };
}

/* ------------------------------------------------------------------ */
/* Online shop: new order / hire request                               */
/* ------------------------------------------------------------------ */

export async function sendShopNotification(input: {
  organizationId: number;
  shopName: string;
  kind: "order" | "booking";
  reference: string;
  customerName: string;
  customerPhone: string;
  customerEmail?: string | null;
  totalLabel: string;
  lines: string[];
  staff: { email: string; name: string }[];
  /** Private link to follow this order or hire without an account. */
  trackUrl?: string | null;
}) {
  const what = input.kind === "order" ? "online order" : "vehicle hire request";
  const link = `${appBaseUrl()}/dashboard/${input.kind === "order" ? "sales" : "bookings"}`;
  const rows =
    row("Reference", input.reference) +
    row("Customer", input.customerName) +
    row("Phone", input.customerPhone) +
    row("Total", input.totalLabel);
  const list = input.lines.map((l) => `<li>${escapeHtml(l)}</li>`).join("");
  for (const person of input.staff) {
    await sendEmail({
      to: person.email,
      toName: person.name,
      organizationId: input.organizationId,
      subject: `New ${what} ${input.reference} — ${input.shopName}`,
      template: input.kind === "order" ? "shop_order" : "booking_request",
      html: layout({
        heading: `New ${what}`,
        body: `<p>${escapeHtml(input.customerName)} just placed a ${what} on your Itekadeck shop.</p>${detailTable(rows)}<ul style="padding-left:18px;">${list}</ul>
          <p style="margin:24px 0;"><a href="${link}" style="background:#0f766e;color:#fff;text-decoration:none;font-weight:600;font-size:14px;padding:12px 22px;border-radius:10px;display:inline-block;">Open in Itekadeck</a></p>`,
      }),
      text: `New ${what} ${input.reference} from ${input.customerName} (${input.customerPhone}). Total ${input.totalLabel}.\n${input.lines.join("\n")}\n${link}`,
    }).catch(() => {});
  }
  if (input.customerEmail) {
    await sendEmail({
      to: input.customerEmail,
      toName: input.customerName,
      organizationId: input.organizationId,
      subject: `${input.shopName}: we received your ${input.kind === "order" ? "order" : "booking request"} ${input.reference}`,
      template: input.kind === "order" ? "shop_order" : "booking_request",
      html: layout({
        heading: `Thank you, ${escapeHtml(firstName(input.customerName))}`,
        body: `<p>${escapeHtml(input.shopName)} received your ${input.kind === "order" ? "order" : "booking request"} and will contact you on ${escapeHtml(input.customerPhone)} to confirm${input.kind === "order" ? " delivery and payment" : " the booking"}.</p>${detailTable(
          row(input.kind === "order" ? "Order number" : "Booking number", `<strong>${escapeHtml(input.reference)}</strong>`) +
            row("Placed", escapeHtml(formatDateTime(new Date()))) +
            row("Total", input.totalLabel),
        )}<ul style="padding-left:18px;">${list}</ul>${
          input.trackUrl
            ? `<p style="margin:24px 0 8px;"><a href="${escapeHtml(input.trackUrl)}" style="background:#0f766e;color:#fff;text-decoration:none;font-weight:600;font-size:14px;padding:12px 22px;border-radius:10px;display:inline-block;">Track your ${input.kind === "order" ? "order" : "booking"}</a></p><p style="font-size:13px;color:#64748b;">Keep this email: the button shows the progress, what you've paid and what's still due, at any time, with no account. You can also send proof of payment from there. Or go to the shop's Track page and enter ${escapeHtml(input.reference)} with your phone number.</p>`
            : ""
        }`,
        footer: `Sent on behalf of ${escapeHtml(input.shopName)} by Itekadeck.`,
      }),
      text: `${input.shopName} received your ${input.kind} ${input.reference}. Total ${input.totalLabel}. They will contact you on ${input.customerPhone}.${input.trackUrl ? `\nTrack it (no account needed): ${input.trackUrl}` : ""}`,
    }).catch(() => {});
  }
}

/* ------------------------------------------------------------------ */
/* 2.8 — branded customer emails and staff alerts                      */
/* ------------------------------------------------------------------ */

const HEX = /^#[0-9a-f]{6}$/i;

/** Plain building blocks so callers never hand-write unescaped HTML. */
export const emailParts = {
  p: (text: string) => `<p>${escapeHtml(text)}</p>`,
  rows: (pairs: Array<[string, string]>) => detailTable(pairs.map(([k, v]) => row(escapeHtml(k), v)).join("")),
  list: (items: string[]) => `<ul style="padding-left:18px;">${items.map((i) => `<li>${escapeHtml(i)}</li>`).join("")}</ul>`,
  button: (label: string, href: string, accent = "#0f766e") =>
    `<p style="margin:24px 0;"><a href="${escapeHtml(href)}" style="background:${HEX.test(accent) ? accent : "#0f766e"};color:#fff;text-decoration:none;font-weight:600;font-size:14px;padding:12px 22px;border-radius:10px;display:inline-block;">${escapeHtml(label)}</a></p>`,
};

/**
 * An email sent on behalf of a company to one of its customers. `bodyHtml`
 * must be built from `emailParts` (everything in it is already escaped).
 */
export async function sendCompanyEmail(input: {
  organizationId: number;
  companyName: string;
  brandColor?: string | null;
  to: string;
  toName: string;
  subject: string;
  heading: string;
  bodyHtml: string;
  text: string;
  template: EmailTemplate;
}) {
  return sendEmail({
    to: input.to,
    toName: input.toName,
    organizationId: input.organizationId,
    subject: input.subject,
    template: input.template,
    html: layout({
      heading: escapeHtml(input.heading),
      body: input.bodyHtml,
      accent: input.brandColor && HEX.test(input.brandColor) ? input.brandColor : undefined,
      footer: `Sent on behalf of ${escapeHtml(input.companyName)} by Itekadeck.`,
    }),
    text: input.text,
  }).catch((error) => {
    console.error("[mail] company email failed", error);
    return null;
  });
}

/** An alert to a staff member about their own workspace. */
export async function sendStaffAlert(input: { organizationId: number; to: string; toName: string; subject: string; heading: string; bodyHtml: string; text: string; template: EmailTemplate }) {
  return sendEmail({
    to: input.to,
    toName: input.toName,
    organizationId: input.organizationId,
    subject: input.subject,
    template: input.template,
    html: layout({ heading: escapeHtml(input.heading), body: input.bodyHtml }),
    text: input.text,
  }).catch((error) => {
    console.error("[mail] staff alert failed", error);
    return null;
  });
}
