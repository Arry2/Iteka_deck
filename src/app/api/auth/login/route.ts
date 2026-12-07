import { after, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { users } from "@/db/schema";
import { createSession, purgeExpiredSessions, requestMeta, verifyPassword } from "@/lib/auth";
import { sendSecurityAlert } from "@/lib/notifications";
import {
  ApiError,
  assertUnderLimit,
  clearLimit,
  clientIp,
  jsonError,
  rateLimit,
  readJson,
  recordHit,
  requireString,
} from "@/lib/api-helpers";
import { ensureSeeded } from "@/lib/seed";
import { describeDevice, recordLogin, recordSuccessfulLogin } from "@/lib/security-log";
import { createToken, issueVerificationToken } from "@/lib/verification";

export const dynamic = "force-dynamic";

type Body = { email?: string; password?: string };

const WINDOW = 15 * 60_000;
/** Wrong passwords for one account (from any IP) before it is locked for the window. */
const ACCOUNT_LOCK_THRESHOLD = 10;

export async function POST(request: Request) {
  let email = "";
  try {
    await ensureSeeded();
    const body = await readJson<Body>(request);
    email = requireString(body.email, "Email", 200).toLowerCase();
    const password = requireString(body.password, "Password", 200);

    // Failed attempts are limited per IP+email (stops guessing) and, more
    // loosely, per email (stops distributed guessing) — successful sign-ins
    // never count, so an attacker can't easily lock a real user out.
    const ip = clientIp(request);
    try {
      await assertUnderLimit(`login:ip:${ip}`, 50, WINDOW);
      await assertUnderLimit(`login:pair:${ip}:${email}`, 10, WINDOW);
      await assertUnderLimit(`login:email:${email}`, ACCOUNT_LOCK_THRESHOLD, WINDOW);
    } catch (limited) {
      await recordLogin(request, { email, outcome: "rate_limited" });
      throw limited;
    }

    const [user] = await db.select().from(users).where(eq(users.email, email)).limit(1);
    // Always run the hash so response time does not reveal whether the email exists.
    const valid = verifyPassword(password, user?.passwordHash);
    if (!user || !valid) {
      await recordHit(`login:ip:${ip}`, WINDOW);
      await recordHit(`login:pair:${ip}:${email}`, WINDOW);
      const accountFailures = await recordHit(`login:email:${email}`, WINDOW);
      if (user && accountFailures === ACCOUNT_LOCK_THRESHOLD) {
        // Tell the real owner their account is under attack (once per lock).
        const { ip: alertIp, userAgent } = await requestMeta();
        // after(): runs once the response is sent and keeps a serverless
        // function alive until the email is out.
        const alert = {
          to: user.email,
          name: user.name,
          kind: "account_locked",
          ip: alertIp,
          device: describeDevice(userAgent),
          when: new Date(),
        } as const;
        after(() => sendSecurityAlert(alert).catch(() => {}));
      }
      await recordLogin(request, { userId: user?.id, email, outcome: user ? "bad_password" : "unknown_email" });
      throw new ApiError("Incorrect email or password.", 401, "invalid_credentials");
    }
    if (user.isBlocked) {
      await recordLogin(request, { userId: user.id, email, outcome: "blocked" });
      throw new ApiError("This account has been suspended. Contact support.", 403, "blocked");
    }

    if (!user.emailVerifiedAt) {
      await recordLogin(request, { userId: user.id, email, outcome: "unverified" });
      let status: "sent" | "captured" | "failed" | "throttled" = "throttled";
      try {
        await rateLimit(`verify-mail:${user.id}`, 3, WINDOW);
        status = (await issueVerificationToken(user.id, user.email, user.name)).status;
      } catch {
        /* throttled — an earlier email is still valid */
      }
      const hint =
        status === "sent"
          ? `We've emailed a new verification link to ${user.email}. Check your inbox and spam folder.`
          : status === "captured"
            ? "Email delivery is not configured on this server, so the link was saved to the platform email outbox."
            : status === "failed"
              ? "We couldn't send a verification email right now. Please try again later."
              : "Use the most recent verification link we sent you.";
      throw new ApiError(`Please verify your email before signing in. ${hint}`, 403, "email_unverified");
    }

    // Two-factor: the password alone does not create a session.
    if (user.totpEnabledAt) {
      const challenge = await createToken(user.id, "mfa");
      await recordLogin(request, { userId: user.id, email, outcome: "mfa_required" });
      return NextResponse.json({ ok: true, mfaRequired: true, challenge });
    }

    await clearLimit(`login:pair:${ip}:${email}`);
    await createSession(user.id);
    await recordSuccessfulLogin(request, user, "password");
    if (Math.random() < 0.05) void purgeExpiredSessions();
    return NextResponse.json({ ok: true, twoFactorEnabled: false });
  } catch (error) {
    return jsonError(error);
  }
}
