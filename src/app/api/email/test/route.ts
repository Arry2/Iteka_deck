import { NextResponse } from "next/server";
import { assertOwner, auth, jsonError, rateLimit } from "@/lib/api-helpers";
import { escapeHtml } from "@/lib/html";
import { mailerTransportName, sendEmail } from "@/lib/mailer";

export const dynamic = "force-dynamic";

/**
 * Sends a test email so SMTP can be verified from the UI.
 * Without SMTP credentials the message is captured in the outbox instead,
 * which is itself a useful check that the mail pipeline works.
 */
export async function POST() {
  try {
    const session = await auth();
    assertOwner(session);
    await rateLimit(`email-test:${session.user.id}`, 5, 10 * 60_000);
    const result = await sendEmail({
      to: session.user.email,
      toName: session.user.name,
      subject: "Itekadeck — SMTP test",
      template: "welcome",
      html: `<p>Hi ${escapeHtml(session.user.name)},</p><p>This is a test message. If you can read it, email delivery is working for <strong>${escapeHtml(session.user.email)}</strong>.</p>`,
      text: `Hi ${session.user.name}, this is a test message. If you can read it, email delivery is working for ${session.user.email}.`,
    });
    return NextResponse.json({
      ok: result.status !== "failed",
      status: result.status,
      mode: mailerTransportName(),
      error: result.error ?? null,
    });
  } catch (error) {
    return jsonError(error);
  }
}
