/**
 * Security knobs read from the environment (see .env.example).
 */

export type TwoFactorPolicy = "off" | "admins" | "all";

/**
 * REQUIRE_2FA:
 *   admins (default in production) — the platform owner and every organisation
 *          owner/admin must turn on two-factor before they can use the app
 *   all    — every user must
 *   off    — optional (default in development)
 */
export function twoFactorPolicy(): TwoFactorPolicy {
  const raw = (process.env.REQUIRE_2FA ?? "").trim().toLowerCase();
  if (raw === "all" || raw === "admins" || raw === "off") return raw;
  if (raw === "true" || raw === "1" || raw === "yes") return "admins";
  if (raw === "false" || raw === "0" || raw === "no") return "off";
  return process.env.NODE_ENV === "production" ? "admins" : "off";
}

type PolicySubject = {
  user: { role: string; twoFactorEnabled: boolean };
  orgs: { id: number; role: string }[];
};

/** True when this user must set up two-factor before doing anything else. */
export function twoFactorSetupRequired(session: PolicySubject): boolean {
  if (session.user.twoFactorEnabled) return false;
  const policy = twoFactorPolicy();
  if (policy === "all") return true;
  if (policy === "admins") {
    return session.user.role === "owner" || session.orgs.some((o) => o.id > 0 && (o.role === "owner" || o.role === "admin"));
  }
  return false;
}

const minutes = (name: string, fallback: number, min: number, max: number) => {
  const n = Number(process.env[name]);
  return Number.isFinite(n) && n >= min ? Math.min(n, max) : fallback;
};

/** Sign out after this many minutes without any request (default 120). */
export const sessionIdleMinutes = () => minutes("SESSION_IDLE_MINUTES", 120, 5, 60 * 24 * 30);

/** Sessions end this many days after sign-in, however active (default 7). */
export const sessionMaxDays = () => minutes("SESSION_MAX_DAYS", 7, 1, 90);
