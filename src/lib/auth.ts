import "server-only";

import { createHash, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { cache } from "react";
import { cookies, headers } from "next/headers";
import { and, desc, eq, gt, lt, ne } from "drizzle-orm";
import { db } from "@/db";
import { memberships, organizations, sessions, subscriptions, users } from "@/db/schema";
import { ipFromHeaders } from "@/lib/client-ip";
import { parseProducts, type ProductKey } from "@/lib/access";
import { ensureSchema } from "@/db/bootstrap";
import { asPlanId, entitlementsFor, type Entitlements } from "@/lib/plans";

import { ORG_COOKIE, SESSION_COOKIE } from "@/lib/cookie-names";
import { sessionIdleMinutes, sessionMaxDays } from "@/lib/security-policy";

export { ORG_COOKIE, SESSION_COOKIE };

/** A valid hash of a random password, used to keep login timing constant. */
const DUMMY_HASH = `${"0".repeat(32)}:${"0".repeat(128)}`;

export function hashPassword(password: string) {
  const salt = randomBytes(16).toString("hex");
  const derived = scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, stored: string | null | undefined) {
  const [salt, key] = (stored ?? DUMMY_HASH).split(":");
  if (!salt || !key) return false;
  const derived = scryptSync(password, salt, 64);
  const expected = Buffer.from(key, "hex");
  if (expected.length !== derived.length) return false;
  return timingSafeEqual(derived, expected);
}

/** Session ids are stored as SHA-256 digests; only the browser has the raw value. */
export function hashSessionToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

/** Client IP and user agent of the current request (best effort). */
export async function requestMeta() {
  const h = await headers();
  const ip = ipFromHeaders(h);
  const userAgent = (h.get("user-agent") ?? "unknown").slice(0, 255);
  return { ip, userAgent };
}

export async function createSession(userId: number) {
  const token = randomBytes(32).toString("hex");
  const expiresAt = new Date(Date.now() + sessionMaxDays() * 24 * 60 * 60 * 1000);
  const { ip, userAgent } = await requestMeta();
  await db
    .insert(sessions)
    .values({ token: hashSessionToken(token), userId, expiresAt, ip, userAgent, lastSeenAt: new Date() });
  const jar = await cookies();
  jar.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    expires: expiresAt,
  });
  return token;
}

/** Signs a user out everywhere (optionally keeping the current session, given its raw cookie value). */
export async function destroyOtherSessions(userId: number, keepToken?: string) {
  await db
    .delete(sessions)
    .where(
      keepToken
        ? and(eq(sessions.userId, userId), ne(sessions.token, hashSessionToken(keepToken)))
        : eq(sessions.userId, userId),
    );
}

export async function currentSessionToken() {
  const jar = await cookies();
  return jar.get(SESSION_COOKIE)?.value ?? null;
}

/** Housekeeping: drop expired sessions (called opportunistically on login). */
export async function purgeExpiredSessions() {
  await db.delete(sessions).where(lt(sessions.expiresAt, new Date())).catch(() => {});
}

export async function destroySession() {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token) {
    await db.delete(sessions).where(eq(sessions.token, hashSessionToken(token)));
  }
  jar.delete(SESSION_COOKIE);
  jar.delete(ORG_COOKIE);
}

export type SessionUser = {
  id: number;
  name: string;
  email: string;
  role: string;
  jobTitle: string | null;
  phone: string | null;
  accent: string;
  isBlocked: boolean;
  createdAt: Date;
  /** Two-factor authentication is switched on. */
  twoFactorEnabled: boolean;
};

export type OrgContext = {
  id: number;
  name: string;
  slug: string;
  plan: string;
  status: string;
  currency: string;
  /** The caller's role *inside this organisation*: owner | admin | staff | dispatcher | shop_manager */
  role: string;
  /** Itekadeck products this organisation uses (sales | logistics | shop). */
  products: ProductKey[];
};

export type SessionContext = {
  user: SessionUser;
  plan: ReturnType<typeof asPlanId>;
  status: string;
  grantedByOwner: boolean;
  currentPeriodEnd: Date | null;
  entitlements: Entitlements;
  /** Active organisation — the tenant that scopes every query. */
  org: OrgContext;
  /** All organisations the user belongs to (for the switcher). */
  orgs: OrgContext[];
};

/** Memoised per request, so layouts and pages can both call it cheaply. */
export const getSession = cache(loadSession);

async function loadSession(): Promise<SessionContext | null> {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (!token) return null;
  // Pages render in parallel with the layout that runs the schema upgrade, so
  // wait for it here (a resolved promise after the first request) — otherwise
  // the first request after an upgrade can query columns that don't exist yet.
  await ensureSchema();

  const rows = await db
    .select({
      user: users,
      token: sessions.token,
      lastSeenAt: sessions.lastSeenAt,
      createdAt: sessions.createdAt,
    })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(and(eq(sessions.token, hashSessionToken(token)), gt(sessions.expiresAt, new Date())))
    .limit(1);

  const row = rows[0];
  if (!row) return null;

  // Idle timeout: a session nobody has used for a while is dead.
  const now = Date.now();
  const lastSeen = new Date(row.lastSeenAt ?? row.createdAt).getTime();
  if (now - lastSeen > sessionIdleMinutes() * 60_000) {
    await db.delete(sessions).where(eq(sessions.token, row.token)).catch(() => {});
    return null;
  }
  if (now - lastSeen > 60_000) {
    await db
      .update(sessions)
      .set({ lastSeenAt: new Date(now) })
      .where(eq(sessions.token, row.token))
      .catch(() => {});
  }

  // Organisations this user belongs to.
  const orgRows = await db
    .select({
      id: organizations.id,
      name: organizations.name,
      slug: organizations.slug,
      plan: organizations.plan,
      status: organizations.status,
      currency: organizations.currency,
      productList: organizations.products,
      role: memberships.role,
    })
    .from(memberships)
    .innerJoin(organizations, eq(organizations.id, memberships.organizationId))
    .where(eq(memberships.userId, row.user.id))
    .orderBy(desc(memberships.createdAt))
    .then((list) => list.map(({ productList, ...o }) => ({ ...o, products: parseProducts(productList) })));

  // Default to the most recent membership. A cookie can override it (org switcher).
  const requestedOrg = Number(jar.get(ORG_COOKIE)?.value ?? 0);
  const activeOrg =
    orgRows.find((o) => o.id === requestedOrg) ?? orgRows[0] ?? null;

  // The organisation's plan drives entitlements, not the user's own record.
  const [sub] = activeOrg
    ? await db
        .select()
        .from(subscriptions)
        .where(eq(subscriptions.organizationId, activeOrg.id))
        .orderBy(desc(subscriptions.updatedAt))
        .limit(1)
    : [];

  // A plan gifted by the platform owner ends on its date: Starter from then on.
  const giftOver = Boolean(sub?.grantedByOwner && sub.currentPeriodEnd && sub.currentPeriodEnd.getTime() <= Date.now() && sub.plan !== "free");
  if (giftOver) void import("@/lib/owner-actions").then((m) => m.expireGifts()).catch(() => {});
  const plan = giftOver ? "free" : asPlanId(sub?.plan ?? activeOrg?.plan ?? "free");
  const status = sub?.status ?? "active";
  const isOwner = row.user.role === "owner";

  const sessionUser: SessionUser = {
    id: row.user.id,
    name: row.user.name,
    email: row.user.email,
    role: row.user.role,
    jobTitle: row.user.jobTitle,
    phone: row.user.phone,
    accent: row.user.accent,
    isBlocked: row.user.isBlocked,
    createdAt: row.user.createdAt,
    twoFactorEnabled: Boolean(row.user.totpEnabledAt),
  };

  // Users without any membership (e.g. removed from their only team) get an
  // empty placeholder; requireOrg() rejects it for every tenant operation.
  const fallbackOrg: OrgContext = {
    id: 0,
    name: "No organisation",
    slug: "none",
    plan: "free",
    status: "active",
    currency: "USD",
    role: "staff",
    products: [],
  };

  return {
    user: sessionUser,
    plan,
    status,
    grantedByOwner: sub?.grantedByOwner ?? false,
    currentPeriodEnd: sub?.currentPeriodEnd ?? null,
    entitlements: entitlementsFor(plan, status, sub?.grantedByOwner ?? false, sub?.currentPeriodEnd ?? null, isOwner),
    org: activeOrg ?? fallbackOrg,
    orgs: orgRows.length > 0 ? orgRows : [fallbackOrg],
  };
}

export async function requireSession(): Promise<SessionContext> {
  const session = await getSession();
  if (!session) throw new Error("UNAUTHORIZED");
  return session;
}

/** True for the Itekadeck platform owner (super admin). */
export function isPlatformOwnerRole(role: string) {
  return role === "owner";
}
