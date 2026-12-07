import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { users } from "@/db/schema";
import { ApiError, clientIp, jsonError, normaliseEmail, rateLimit, readJson } from "@/lib/api-helpers";
import { ensureSeeded } from "@/lib/seed";
import { consumeToken, issueVerificationToken } from "@/lib/verification";

export const dynamic = "force-dynamic";

/**
 * Consumes an emailed verification token and marks the address verified.
 * Body: { token: string }
 */
export async function POST(request: Request) {
  try {
    await ensureSeeded();
    await rateLimit(`verify:${clientIp(request)}`, 20, 15 * 60_000);
    const body = await readJson<{ token?: string }>(request);
    const token = String(body.token ?? "").trim();
    if (!token) throw new ApiError("A verification token is required.", 422, "validation");

    const record = await consumeToken(token, ["verify"]);
    if (!record) {
      throw new ApiError("That link is invalid, expired or already used. Request a new one.", 400, "invalid_token");
    }

    await db.update(users).set({ emailVerifiedAt: new Date() }).where(eq(users.id, record.userId));
    const [user] = await db
      .select({ email: users.email, name: users.name })
      .from(users)
      .where(eq(users.id, record.userId))
      .limit(1);
    if (!user) throw new ApiError("Account not found.", 404, "not_found");

    return NextResponse.json({ ok: true, email: user.email, name: user.name });
  } catch (error) {
    return jsonError(error);
  }
}

/**
 * Re-issues a verification email. Body: { email: string }
 * Always answers 200 so it cannot be used to enumerate accounts.
 */
export async function PUT(request: Request) {
  try {
    await ensureSeeded();
    await rateLimit(`resend:${clientIp(request)}`, 5, 15 * 60_000);
    const body = await readJson<{ email?: string }>(request);
    const email = normaliseEmail(body.email);

    const [user] = await db
      .select({ id: users.id, name: users.name, email: users.email, verified: users.emailVerifiedAt })
      .from(users)
      .where(eq(users.email, email))
      .limit(1);

    if (user && !user.verified) {
      try {
        await rateLimit(`verify-mail:${user.id}`, 3, 15 * 60_000);
        await issueVerificationToken(user.id, user.email, user.name);
      } catch {
        /* throttled per user — answer the same way */
      }
    }
    return NextResponse.json({ ok: true, sent: true });
  } catch (error) {
    return jsonError(error);
  }
}
