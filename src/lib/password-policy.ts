import "server-only";

import { createHash } from "node:crypto";
import { ApiError } from "@/lib/api-helpers";

export const MIN_PASSWORD_LENGTH = 10;
const MAX_PASSWORD_LENGTH = 200;

/** A short list of the most-used passwords, checked even when offline. */
const COMMON = new Set([
  "password", "password1", "password12", "password123", "password1234", "passw0rd", "p@ssw0rd", "p@ssword",
  "123456789", "1234567890", "12345678910", "0123456789", "1234512345", "1122334455", "1111111111", "0000000000",
  "qwertyuiop", "qwerty1234", "qwerty12345", "1q2w3e4r5t", "1qaz2wsx3edc", "zaq12wsx", "asdfghjkl", "asdfghjkl1",
  "iloveyou12", "iloveyou123", "letmein123", "welcome123", "welcome1234", "admin12345", "administrator",
  "abcdefghij", "abc1234567", "abcd123456", "football123", "baseball123", "dragon1234", "monkey1234", "sunshine12",
  "princess12", "superman12", "trustno1234", "changeme123", "computer12", "internet12", "starwars12", "whatever12",
  "itekadeck123", "itekadeck2026", "password2025", "password2026", "kigali1234", "rwanda1234",
]);

function looksTrivial(password: string) {
  const lower = password.toLowerCase();
  if (COMMON.has(lower)) return true;
  if (/^(.)\1+$/.test(password)) return true; // aaaaaaaaaa
  if (/^(?:0123456789|1234567890|9876543210|abcdefghijklmnopqrstuvwxyz)/.test(lower)) return true;
  return false;
}

/**
 * Checks the Have I Been Pwned "Pwned Passwords" range API using
 * k-anonymity: only the first 5 characters of the SHA-1 hash leave the
 * server. Fails open (returns 0) if the service is unreachable.
 * Set PASSWORD_BREACH_CHECK=false to disable.
 */
async function breachCount(password: string) {
  if (process.env.PASSWORD_BREACH_CHECK?.trim().toLowerCase() === "false") return 0;
  const sha1 = createHash("sha1").update(password).digest("hex").toUpperCase();
  const prefix = sha1.slice(0, 5);
  const suffix = sha1.slice(5);
  try {
    const res = await fetch(`https://api.pwnedpasswords.com/range/${prefix}`, {
      headers: { "Add-Padding": "true", "User-Agent": "Itekadeck-password-check" },
      signal: AbortSignal.timeout(2500),
      cache: "no-store",
    });
    if (!res.ok) return 0;
    for (const line of (await res.text()).split("\n")) {
      const [hash, count] = line.trim().split(":");
      if (hash === suffix) return Number(count) || 0;
    }
    return 0;
  } catch {
    return 0;
  }
}

/**
 * Validates a NEW password (sign-up, reset, invite, change). Sign-in is never
 * blocked by this policy, so existing users with older passwords can still log in.
 */
export async function validateNewPassword(
  value: unknown,
  context: { email?: string | null; name?: string | null } = {},
  field = "Password",
) {
  if (typeof value !== "string" || value.length < MIN_PASSWORD_LENGTH) {
    throw new ApiError(`${field} must be at least ${MIN_PASSWORD_LENGTH} characters.`, 422, "weak_password");
  }
  if (value.length > MAX_PASSWORD_LENGTH) throw new ApiError(`${field} is too long.`, 422, "weak_password");
  if (looksTrivial(value)) {
    throw new ApiError(`${field} is too common. Try a short phrase of a few unrelated words.`, 422, "weak_password");
  }
  const lower = value.toLowerCase();
  const local = context.email?.split("@")[0]?.toLowerCase();
  if (local && local.length >= 4 && lower.includes(local)) {
    throw new ApiError(`${field} must not contain your email address.`, 422, "weak_password");
  }
  const first = context.name?.trim().split(/\s+/)[0]?.toLowerCase();
  if (first && first.length >= 4 && lower.replace(/[^a-z]/g, "") === first) {
    throw new ApiError(`${field} must not be just your name.`, 422, "weak_password");
  }
  const seen = await breachCount(value);
  if (seen > 0) {
    throw new ApiError(
      `This password has appeared in ${seen.toLocaleString("en-US")} known data breaches. Please choose a different one.`,
      422,
      "breached_password",
    );
  }
  return value;
}
