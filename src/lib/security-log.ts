import "server-only";

import { and, desc, eq, lt, ne } from "drizzle-orm";
import { db } from "@/db";
import { loginEvents } from "@/db/schema";
import { clientIp, rateLimit } from "@/lib/api-helpers";
import { sendSecurityAlert } from "@/lib/notifications";

export type LoginOutcome =
  | "success"
  | "bad_password"
  | "unknown_email"
  | "unverified"
  | "blocked"
  | "mfa_required"
  | "mfa_failed"
  | "rate_limited"
  | "password_reset";

export type LoginMethod = "password" | "totp" | "recovery_code" | "reset_link" | "invite_link";

const RETENTION_DAYS = 180;

function userAgentOf(request: Request) {
  return (request.headers.get("user-agent") ?? "unknown").slice(0, 255);
}

/** A readable device label from a user-agent string ("Chrome on Windows"). */
export function describeDevice(ua: string | null | undefined) {
  if (!ua) return "Unknown device";
  const browser = /Edg\//.test(ua)
    ? "Edge"
    : /OPR\//.test(ua)
      ? "Opera"
      : /Firefox\//.test(ua)
        ? "Firefox"
        : /Chrome\//.test(ua)
          ? "Chrome"
          : /Safari\//.test(ua)
            ? "Safari"
            : /curl|node|python|undici/i.test(ua)
              ? "Script"
              : "Browser";
  const os = /Windows/.test(ua)
    ? "Windows"
    : /Android/.test(ua)
      ? "Android"
      : /iPhone|iPad/.test(ua)
        ? "iOS"
        : /Mac OS X/.test(ua)
          ? "macOS"
          : /Linux/.test(ua)
            ? "Linux"
            : "unknown OS";
  return `${browser} on ${os}`;
}

/** Network bucket for "same place" checks: /24 for IPv4, /48 for IPv6. */
function network(ip: string) {
  if (ip.includes(":")) return ip.split(":").slice(0, 3).join(":");
  return ip.split(".").slice(0, 3).join(".");
}

/** Writes one sign-in event. Never throws — logging must not break sign-in. */
export async function recordLogin(
  request: Request,
  event: { userId?: number | null; email: string; outcome: LoginOutcome; method?: LoginMethod },
) {
  try {
    await db.insert(loginEvents).values({
      userId: event.userId ?? null,
      email: event.email.slice(0, 200),
      outcome: event.outcome,
      method: event.method ?? "password",
      ip: clientIp(request).slice(0, 64),
      userAgent: userAgentOf(request),
    });
    if (Math.random() < 0.02) {
      const cutoff = new Date(Date.now() - RETENTION_DAYS * 86400000);
      await db.delete(loginEvents).where(lt(loginEvents.createdAt, cutoff));
    }
  } catch (error) {
    console.warn("[security-log]", error instanceof Error ? error.message : error);
  }
}

/**
 * Records a successful sign-in and emails the user when it comes from a
 * browser + network combination not seen in their previous successful
 * sign-ins. The very first sign-in never alerts.
 */
export async function recordSuccessfulLogin(
  request: Request,
  user: { id: number; email: string; name: string },
  method: LoginMethod,
) {
  const ip = clientIp(request);
  const ua = userAgentOf(request);
  try {
    const previous = await db
      .select({ ip: loginEvents.ip, userAgent: loginEvents.userAgent })
      .from(loginEvents)
      .where(and(eq(loginEvents.userId, user.id), eq(loginEvents.outcome, "success")))
      .orderBy(desc(loginEvents.createdAt))
      .limit(50);
    const known = previous.some(
      (p) => describeDevice(p.userAgent) === describeDevice(ua) && network(p.ip ?? "") === network(ip),
    );
    await recordLogin(request, { userId: user.id, email: user.email, outcome: "success", method });
    if (previous.length > 0 && !known) {
      rateLimit(`alert:new-device:${user.id}`, 5, 60 * 60_000);
      await sendSecurityAlert({
        to: user.email,
        name: user.name,
        kind: "new_sign_in",
        ip,
        device: describeDevice(ua),
        when: new Date(),
      });
    }
    if (method === "recovery_code") {
      await sendSecurityAlert({ to: user.email, name: user.name, kind: "recovery_code_used", ip, device: describeDevice(ua), when: new Date() });
    }
  } catch (error) {
    // Alerts are best-effort (throttled or mail failure) — never block sign-in.
    if (!(error instanceof Error && error.message.startsWith("Too many"))) {
      console.warn("[security-log]", error instanceof Error ? error.message : error);
    }
  }
}

/** Recent sign-in activity for the user's own security page. */
export async function recentLoginEvents(userId: number, limit = 20) {
  const rows = await db
    .select()
    .from(loginEvents)
    .where(and(eq(loginEvents.userId, userId), ne(loginEvents.outcome, "mfa_required")))
    .orderBy(desc(loginEvents.createdAt))
    .limit(limit);
  return rows.map((r) => ({
    id: r.id,
    outcome: r.outcome,
    method: r.method,
    ip: r.ip,
    device: describeDevice(r.userAgent),
    createdAt: r.createdAt,
  }));
}
