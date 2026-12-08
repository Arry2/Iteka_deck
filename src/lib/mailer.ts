import "server-only";

import { db } from "@/db";
import { emailOutbox } from "@/db/schema";
import { insertReturning } from "@/db/crud";

export type EmailTemplate =
  | "verify_email"
  | "payment_receipt"
  | "payout_notification"
  | "payment_failed"
  | "password_reset"
  | "security_alert"
  | "team_invite"
  | "welcome"
  | "shop_order"
  | "booking_request"
  | "customer_verify"
  | "invoice"
  | "invoice_refunded"
  | "pickup_reminder"
  | "return_reminder"
  | "overdue_alert"
  | "fleet_digest"
  | "plan_gift"
  | "payment_update"
  | "balance_reminder";

export type SendEmailInput = {
  to: string;
  toName?: string | null;
  subject: string;
  template: EmailTemplate;
  html: string;
  text: string;
  /** Organisation the email relates to (for the outbox), if any. */
  organizationId?: number | null;
};

export type SendEmailResult = {
  id: number;
  status: "sent" | "captured" | "failed";
  /** True when a real SMTP transport delivered the message. */
  delivered: boolean;
  error?: string;
};

/* ------------------------------------------------------------------ */
/* Transport configuration                                             */
/* ------------------------------------------------------------------ */

/**
 * SMTP is optional. When any of these are missing the message is still written
 * to `email_outbox` (status "captured") and logged, so the flow is testable
 * end-to-end and the owner can read every email inside the app.
 */
export function smtpConfig() {
  const host = process.env.SMTP_HOST;
  const port = Number(process.env.SMTP_PORT ?? 587);
  const user = process.env.SMTP_USER;
  const pass = process.env.SMTP_PASSWORD ?? process.env.SMTP_PASS;
  if (!host || !user || !pass) return null;
  return {
    host,
    port,
    secure: port === 465,
    auth: { user, pass },
    from: process.env.SMTP_FROM ?? `Itekadeck <${user}>`,
  };
}

/**
 * Brevo's HTTPS API — use it where SMTP ports are blocked (Render, Railway and
 * most free hosts block 25/465/587). Needs BREVO_API_KEY and a sender address
 * verified in Brevo (MAIL_FROM or SMTP_FROM, e.g. "Itekadeck <billing@you.com>").
 */
export function brevoApiConfig() {
  const apiKey = process.env.BREVO_API_KEY?.trim();
  const from = (process.env.MAIL_FROM ?? process.env.SMTP_FROM ?? "").trim();
  if (!apiKey || !from) return null;
  const match = from.match(/^\s*"?([^"<]*?)"?\s*<([^>]+)>\s*$/);
  const sender = match ? { name: match[1].trim() || "Itekadeck", email: match[2].trim() } : { name: "Itekadeck", email: from };
  return { apiKey, sender };
}

/** "smtp" means a real delivery channel (SMTP or Brevo API) is configured. */
export function mailerMode(): "smtp" | "capture" {
  return brevoApiConfig() || smtpConfig() ? "smtp" : "capture";
}

export function mailerTransportName(): "brevo-api" | "smtp" | "capture" {
  return brevoApiConfig() ? "brevo-api" : smtpConfig() ? "smtp" : "capture";
}

async function sendViaBrevoApi(
  config: NonNullable<ReturnType<typeof brevoApiConfig>>,
  input: SendEmailInput,
): Promise<{ messageId?: string }> {
  const response = await fetch("https://api.brevo.com/v3/smtp/email", {
    method: "POST",
    headers: { "api-key": config.apiKey, "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify({
      sender: config.sender,
      to: [{ email: input.to, ...(input.toName ? { name: input.toName.replace(/[\r\n]/g, " ") } : {}) }],
      subject: input.subject,
      htmlContent: input.html,
      textContent: input.text,
    }),
    signal: AbortSignal.timeout(15_000),
  });
  const body = (await response.json().catch(() => ({}))) as { messageId?: string; message?: string; code?: string };
  if (!response.ok) {
    throw new Error(`Brevo API ${response.status}: ${body.message ?? body.code ?? response.statusText}`);
  }
  return { messageId: body.messageId };
}

/* ------------------------------------------------------------------ */
/* Sending                                                             */
/* ------------------------------------------------------------------ */

type Transport = { sendMail: (options: Record<string, unknown>) => Promise<{ messageId?: string }> };
const transportCache = globalThis as typeof globalThis & { __saledeckSmtp?: { key: string; transport: Transport } };

/** One pooled SMTP connection per process instead of a new one per email. */
async function getTransport(config: NonNullable<ReturnType<typeof smtpConfig>>): Promise<Transport> {
  const key = `${config.host}:${config.port}:${config.auth.user}`;
  if (transportCache.__saledeckSmtp?.key === key) return transportCache.__saledeckSmtp.transport;
  const nodemailer = await import("nodemailer");
  const transport = nodemailer.createTransport({
    pool: true,
    host: config.host,
    port: config.port,
    secure: config.secure,
    auth: config.auth,
  }) as unknown as Transport;
  transportCache.__saledeckSmtp = { key, transport };
  return transport;
}

export async function sendEmail(raw: SendEmailInput): Promise<SendEmailResult> {
  // Names and subjects can contain customer-typed text: no line breaks in headers.
  const oneLine = (v: string) => v.replace(/[\r\n\u2028\u2029]+/g, " ").trim().slice(0, 250);
  const text = raw.text.includes("Powered by Itekadeck") ? raw.text : `${raw.text.trimEnd()}\n\n— Powered by Itekadeck 2026`;
  const input: SendEmailInput = { ...raw, text, subject: oneLine(raw.subject), toName: raw.toName ? oneLine(raw.toName) : raw.toName, to: oneLine(raw.to) };
  const config = smtpConfig();
  const brevo = brevoApiConfig();

  if (!config && !brevo) {
    // Capture mode: persist + console so it is observable in local dev.
    const row = await insertReturning(emailOutbox, {
      organizationId: input.organizationId || null,
      toEmail: input.to,
      toName: input.toName ?? null,
      subject: input.subject,
      template: input.template,
      html: input.html,
      text: input.text,
      status: "captured",
    });
    console.log(
      `\n📬 [mailer:capture] to=${input.to} template=${input.template} subject="${input.subject}"` +
        `\n   (set SMTP_HOST/SMTP_USER/SMTP_PASSWORD to deliver for real)\n`,
    );
    return { id: row.id, status: "captured", delivered: false };
  }

  try {
    const info = brevo
      ? await sendViaBrevoApi(brevo, input)
      : await (await getTransport(config!)).sendMail({
          from: config!.from,
          // Object form: a display name can never inject extra recipients.
          to: input.toName ? { name: input.toName.replace(/[\r\n]/g, " "), address: input.to } : input.to,
          subject: input.subject,
          html: input.html,
          text: input.text,
        });
    const row = await insertReturning(emailOutbox, {
      organizationId: input.organizationId || null,
      toEmail: input.to,
      toName: input.toName ?? null,
      subject: input.subject,
      template: input.template,
      html: input.html,
      text: input.text,
      status: "sent",
      providerMessageId: info.messageId ?? null,
    });
    return { id: row.id, status: "sent", delivered: true };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.warn(`[mailer] ${brevo ? "Brevo API" : "SMTP"} send failed: ${message}`);
    const row = await insertReturning(emailOutbox, {
      organizationId: input.organizationId || null,
      toEmail: input.to,
      toName: input.toName ?? null,
      subject: input.subject,
      template: input.template,
      html: input.html,
      text: input.text,
      status: "failed",
      errorMessage: message,
    });
    return { id: row.id, status: "failed", delivered: false, error: message };
  }
}

/** Absolute base URL for links inside emails. */
export function appBaseUrl() {
  return (
    process.env.APP_BASE_URL ??
    process.env.NEXT_PUBLIC_APP_URL ??
    (process.env.PORT ? `http://localhost:${process.env.PORT}` : "http://localhost:3000")
  );
}

export async function testSmtpConnection() {
  const config = smtpConfig();

  if (!config) {
    return {
      success: false,
      message: "SMTP configuration is incomplete. Application is in capture mode.",
    };
  }

  try {
    const nodemailer = await import("nodemailer");

    const transport = nodemailer.createTransport({
      host: config.host,
      port: config.port,
      secure: config.secure,
      auth: config.auth,
    });

    await transport.verify();

    return {
      success: true,
      message: "SMTP connection successful.",
    };
  } catch (error) {
    return {
      success: false,
      message: error instanceof Error ? error.message : String(error),
    };
  }
}