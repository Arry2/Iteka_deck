import "server-only";

import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { and, eq, isNull, lt, or } from "drizzle-orm";
import { db } from "@/db";
import { users, type User } from "@/db/schema";
import { updateWhere } from "@/db/crud";
import { openSecret } from "@/lib/secret-box";
import { verifyTotp } from "@/lib/totp";

const RECOVERY_CODE_COUNT = 10;

function hashCode(code: string) {
  return createHash("sha256").update(code.toUpperCase().replace(/[^A-Z0-9]/g, "")).digest("hex");
}

/** Ten one-time recovery codes like `7KQ4-M2XD`. Returns the plain codes once, plus what to store. */
export function generateRecoveryCodes() {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no 0/O/1/I
  const codes = Array.from({ length: RECOVERY_CODE_COUNT }, () => {
    const bytes = randomBytes(8);
    const chars = [...bytes].map((b) => alphabet[b % alphabet.length]).join("");
    return `${chars.slice(0, 4)}-${chars.slice(4, 8)}`;
  });
  return { codes, stored: JSON.stringify(codes.map(hashCode)) };
}

export function recoveryCodesLeft(stored: string | null | undefined) {
  try {
    const list = JSON.parse(stored ?? "[]");
    return Array.isArray(list) ? list.length : 0;
  } catch {
    return 0;
  }
}

/**
 * Checks a 6-digit authenticator code. On success the time-step is stored
 * atomically, so the same code can't be used twice (even concurrently).
 */
export async function checkTotp(user: Pick<User, "id" | "totpSecret" | "totpLastStep">, code: string) {
  const secret = openSecret(user.totpSecret);
  if (!secret) return false;
  const step = verifyTotp(secret, code, user.totpLastStep ?? null);
  if (step === null) return false;
  const claimed = await updateWhere(
    users,
    { totpLastStep: step },
    and(eq(users.id, user.id), or(isNull(users.totpLastStep), lt(users.totpLastStep, step))),
  );
  return claimed === 1;
}

/** Checks and burns a recovery code. */
export async function redeemRecoveryCode(user: Pick<User, "id" | "recoveryCodes">, code: string) {
  let list: string[];
  try {
    list = JSON.parse(user.recoveryCodes ?? "[]");
  } catch {
    return false;
  }
  const digest = Buffer.from(hashCode(code));
  const index = list.findIndex((h) => h.length === digest.length && timingSafeEqual(Buffer.from(h), digest));
  if (index < 0) return false;
  const remaining = list.filter((_, i) => i !== index);
  // Compare-and-set on the old value so a code can't be spent twice concurrently.
  const claimed = await updateWhere(
    users,
    { recoveryCodes: JSON.stringify(remaining) },
    and(eq(users.id, user.id), eq(users.recoveryCodes, user.recoveryCodes ?? "")),
  );
  return claimed === 1;
}

/** Accepts either an authenticator code or a recovery code. */
export async function verifySecondFactor(
  user: Pick<User, "id" | "totpSecret" | "totpLastStep" | "recoveryCodes">,
  input: string,
): Promise<"totp" | "recovery_code" | null> {
  const code = input.trim();
  if (/^\d{3}\s?\d{3}$/.test(code)) return (await checkTotp(user, code.replace(/\s/g, ""))) ? "totp" : null;
  if (/^[A-Za-z0-9]{4}-?[A-Za-z0-9]{4}$/.test(code)) return (await redeemRecoveryCode(user, code)) ? "recovery_code" : null;
  return null;
}
