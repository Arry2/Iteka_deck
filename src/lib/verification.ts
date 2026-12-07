import "server-only";

import { createHash, randomBytes } from "node:crypto";
import { and, eq, gt, isNull } from "drizzle-orm";
import { db } from "@/db";
import { emailVerificationTokens } from "@/db/schema";
import { updateWhere } from "@/db/crud";
import { sendPasswordResetEmail, sendVerificationEmail } from "@/lib/notifications";

export type TokenPurpose = "verify" | "reset" | "invite" | "mfa";

const TTL_HOURS: Record<TokenPurpose, number> = {
  verify: 24,
  reset: 1,
  invite: 24 * 7,
  mfa: 10 / 60, // password accepted, waiting for the 2FA code
};

/**
 * Only a SHA-256 digest of each token is stored, so a leaked database (or
 * outbox screen) cannot be replayed into account takeovers. The raw token
 * exists only inside the emailed link.
 */
export function hashToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

/**
 * Creates a fresh single-use token for `purpose`, voiding any outstanding
 * token of the same purpose for that user. Returns the raw token.
 */
export async function createToken(userId: number, purpose: TokenPurpose) {
  await db
    .update(emailVerificationTokens)
    .set({ usedAt: new Date() })
    .where(
      and(
        eq(emailVerificationTokens.userId, userId),
        eq(emailVerificationTokens.purpose, purpose),
        isNull(emailVerificationTokens.usedAt),
      ),
    );

  const token = randomBytes(32).toString("hex");
  const expiresAt = new Date(Date.now() + TTL_HOURS[purpose] * 60 * 60 * 1000);
  await db.insert(emailVerificationTokens).values({ userId, token: hashToken(token), purpose, expiresAt });
  return token;
}

/**
 * Atomically marks a token as used and returns its owner. Returns null when
 * the token is unknown, expired, already used or for a different purpose.
 */
export async function consumeToken(rawToken: string, purposes: TokenPurpose[]) {
  const digest = hashToken(rawToken);
  const [record] = await db
    .select()
    .from(emailVerificationTokens)
    .where(
      and(
        eq(emailVerificationTokens.token, digest),
        isNull(emailVerificationTokens.usedAt),
        gt(emailVerificationTokens.expiresAt, new Date()),
      ),
    )
    .limit(1);
  if (!record || !purposes.includes(record.purpose as TokenPurpose)) return null;

  // Conditional update so two concurrent requests cannot both consume it.
  const claimed = await updateWhere(
    emailVerificationTokens,
    { usedAt: new Date() },
    and(eq(emailVerificationTokens.id, record.id), isNull(emailVerificationTokens.usedAt)),
  );
  if (claimed !== 1) return null;
  return { userId: record.userId, purpose: record.purpose as TokenPurpose };
}

/** Peeks at a token without consuming it (used to render the reset form). */
export async function peekToken(rawToken: string) {
  const [record] = await db
    .select({ purpose: emailVerificationTokens.purpose, userId: emailVerificationTokens.userId })
    .from(emailVerificationTokens)
    .where(
      and(
        eq(emailVerificationTokens.token, hashToken(rawToken)),
        isNull(emailVerificationTokens.usedAt),
        gt(emailVerificationTokens.expiresAt, new Date()),
      ),
    )
    .limit(1);
  return record ?? null;
}

/** Issues a verification token and emails it. */
export async function issueVerificationToken(userId: number, email: string, name: string) {
  const token = await createToken(userId, "verify");
  return sendVerificationEmail(email, name, token);
}

/** Issues a password reset token and emails it. */
export async function issuePasswordReset(userId: number, email: string, name: string) {
  const token = await createToken(userId, "reset");
  return sendPasswordResetEmail(email, name, token);
}
