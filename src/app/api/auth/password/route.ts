import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { users } from "@/db/schema";
import { createSession, destroyOtherSessions, hashPassword } from "@/lib/auth";
import {
  ApiError,
  clientIp,
  jsonError,
  normaliseEmail,
  optionalString,
  rateLimit,
  readJson,
} from "@/lib/api-helpers";
import { ensureSeeded } from "@/lib/seed";
import { consumeToken, issuePasswordReset, peekToken } from "@/lib/verification";
import { validateNewPassword } from "@/lib/password-policy";
import { recordLogin } from "@/lib/security-log";

export const dynamic = "force-dynamic";

/**
 * POST { email } — sends a reset link. Always answers 200 so the endpoint
 * cannot be used to discover which emails have accounts.
 */
export async function POST(request: Request) {
  try {
    await ensureSeeded();
    await rateLimit(`forgot:${clientIp(request)}`, 5, 15 * 60_000);
    const body = await readJson<{ email?: string }>(request);
    const email = normaliseEmail(body.email);
    const [user] = await db
      .select({ id: users.id, name: users.name, email: users.email, isBlocked: users.isBlocked })
      .from(users)
      .where(eq(users.email, email))
      .limit(1);
    if (user && !user.isBlocked) {
      try {
        await rateLimit(`forgot:user:${user.id}`, 3, 60 * 60_000);
        await issuePasswordReset(user.id, user.email, user.name);
      } catch {
        /* throttled per user — answer the same way */
      }
    }
    return NextResponse.json({ ok: true });
  } catch (error) {
    return jsonError(error);
  }
}

/** GET ?token= — checks a reset / invite link before showing the form. */
export async function GET(request: Request) {
  try {
    await ensureSeeded();
    const token = new URL(request.url).searchParams.get("token") ?? "";
    const record = token ? await peekToken(token) : null;
    if (!record || (record.purpose !== "reset" && record.purpose !== "invite")) {
      return NextResponse.json({ valid: false });
    }
    const [user] = await db
      .select({ name: users.name, email: users.email })
      .from(users)
      .where(eq(users.id, record.userId))
      .limit(1);
    return NextResponse.json({ valid: Boolean(user), purpose: record.purpose, email: user?.email, name: user?.name });
  } catch (error) {
    return jsonError(error);
  }
}

/**
 * PUT { token, password, name? } — sets a new password from a reset or invite
 * link, verifies the email address (the link proves ownership), signs out
 * other sessions and signs the user in.
 */
export async function PUT(request: Request) {
  try {
    await ensureSeeded();
    await rateLimit(`reset:${clientIp(request)}`, 10, 15 * 60_000);
    const body = await readJson<{ token?: string; password?: string; name?: string }>(request);
    const token = String(body.token ?? "").trim();
    if (!token) throw new ApiError("This link is missing its token.", 422, "validation");

    // Check the password BEFORE using up the link, so a rejected password
    // doesn't force the user to request a new email.
    const pending = await peekToken(token);
    if (pending && (pending.purpose === "reset" || pending.purpose === "invite")) {
      const [owner] = await db
        .select({ email: users.email, name: users.name })
        .from(users)
        .where(eq(users.id, pending.userId))
        .limit(1);
      await validateNewPassword(body.password, { email: owner?.email, name: body.name ?? owner?.name });
    }
    const password = String(body.password ?? "");

    const record = await consumeToken(token, ["reset", "invite"]);
    if (!record) {
      throw new ApiError("This link is invalid, expired or already used. Request a new one.", 400, "invalid_token");
    }

    const [user] = await db.select().from(users).where(eq(users.id, record.userId)).limit(1);
    if (!user) throw new ApiError("Account not found.", 404, "not_found");
    if (user.isBlocked) throw new ApiError("This account has been suspended.", 403, "blocked");

    const name = record.purpose === "invite" ? optionalString(body.name, 160) : null;
    await db
      .update(users)
      .set({
        passwordHash: hashPassword(password),
        passwordChangedAt: new Date(),
        emailVerifiedAt: user.emailVerifiedAt ?? new Date(),
        ...(name ? { name } : {}),
      })
      .where(eq(users.id, user.id));

    await destroyOtherSessions(user.id);

    // An email link alone must not bypass two-factor authentication:
    // accounts with 2FA sign in again with their new password + code.
    if (user.totpEnabledAt) {
      await recordLogin(request, { userId: user.id, email: user.email, outcome: "password_reset", method: "reset_link" });
      return NextResponse.json({ ok: true, signedIn: false });
    }
    await createSession(user.id);
    await recordLogin(request, {
      userId: user.id,
      email: user.email,
      outcome: "success",
      method: record.purpose === "invite" ? "invite_link" : "reset_link",
    });
    return NextResponse.json({ ok: true, signedIn: true });
  } catch (error) {
    return jsonError(error);
  }
}
