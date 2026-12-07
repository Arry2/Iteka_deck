import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { users } from "@/db/schema";
import { createSession } from "@/lib/auth";
import { ApiError, assertUnderLimit, clientIp, jsonError, rateLimit, readJson, recordHit } from "@/lib/api-helpers";
import { recordLogin, recordSuccessfulLogin } from "@/lib/security-log";
import { verifySecondFactor } from "@/lib/two-factor";
import { consumeToken, hashToken, peekToken } from "@/lib/verification";

export const dynamic = "force-dynamic";

const WINDOW = 15 * 60_000;

/**
 * Second sign-in step. Body: { challenge, code } — `challenge` comes from
 * /api/auth/login after a correct password; `code` is a 6-digit
 * authenticator code or a recovery code.
 */
export async function POST(request: Request) {
  try {
    await rateLimit(`mfa:ip:${clientIp(request)}`, 30, WINDOW);
    const body = await readJson<{ challenge?: string; code?: string }>(request);
    const challenge = String(body.challenge ?? "").trim();
    const code = String(body.code ?? "").trim();
    if (!challenge || !code) throw new ApiError("Enter the code from your authenticator app.", 422, "validation");

    const expired = () => new ApiError("Your sign-in expired. Enter your password again.", 401, "mfa_expired");
    const pending = await peekToken(challenge);
    if (!pending || pending.purpose !== "mfa") throw expired();

    // At most 5 wrong codes per sign-in attempt, 10 per account per 15 minutes.
    const challengeKey = `mfa:challenge:${hashToken(challenge)}`;
    const userKey = `mfa:user:${pending.userId}`;
    await assertUnderLimit(challengeKey, 5, WINDOW);
    await assertUnderLimit(userKey, 10, WINDOW);

    const [user] = await db.select().from(users).where(eq(users.id, pending.userId)).limit(1);
    if (!user || user.isBlocked || !user.totpEnabledAt) throw expired();

    const method = await verifySecondFactor(user, code);
    if (!method) {
      await recordHit(challengeKey, WINDOW);
      await recordHit(userKey, WINDOW);
      await recordLogin(request, { userId: user.id, email: user.email, outcome: "mfa_failed", method: "totp" });
      throw new ApiError("That code isn't right. Check your authenticator app and try again.", 401, "invalid_code");
    }

    const consumed = await consumeToken(challenge, ["mfa"]);
    if (!consumed) throw expired();

    await createSession(user.id);
    await recordSuccessfulLogin(request, user, method);
    return NextResponse.json({ ok: true, method });
  } catch (error) {
    return jsonError(error);
  }
}
