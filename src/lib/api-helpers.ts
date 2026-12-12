import "server-only";

import { NextResponse } from "next/server";
import { and, count, eq, gte, type SQL } from "drizzle-orm";
import type { PgColumn } from "drizzle-orm/pg-core";
import { db } from "@/db";
import { activityLog, customers, memberships, products, sales, vehicles } from "@/db/schema";
import type { Executor } from "@/db/crud";
import { getSession, type SessionContext } from "@/lib/auth";
import { PLANS } from "@/lib/plans";
import { ipFromHeaders } from "@/lib/client-ip";
import { twoFactorSetupRequired } from "@/lib/security-policy";
import { PERMISSION_PRODUCTS, PRODUCTS, roleCan, roleLabel, type Permission, type ProductKey } from "@/lib/access";
import { RateLimitError } from "@/lib/rate-limit";

export class ApiError extends Error {
  status: number;
  code?: string;
  constructor(message: string, status = 400, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

/**
 * The offline app tags each new sale/product with a random id so a request
 * sent twice (the reply was lost, then it synced again) is saved only once.
 */
export function clientRefOf(value: unknown): string | null {
  return typeof value === "string" && /^[A-Za-z0-9_-]{8,64}$/.test(value) ? value : null;
}

/** Unique-constraint violation on either database. */
export function isUniqueViolation(error: unknown) {
  const err = error as { code?: string; errno?: number; cause?: { code?: string; errno?: number } };
  const code = err?.code ?? err?.cause?.code;
  const errno = err?.errno ?? err?.cause?.errno;
  return code === "23505" || code === "ER_DUP_ENTRY" || errno === 1062;
}

export function jsonError(error: unknown) {
  if (error instanceof ApiError) {
    return NextResponse.json({ error: error.message, code: error.code ?? "error" }, { status: error.status });
  }
  if (error instanceof RateLimitError) {
    return NextResponse.json(
      { error: error.message, code: "rate_limited" },
      { status: 429, headers: { "Retry-After": String(Math.ceil(error.retryAfterSeconds)) } },
    );
  }
  if (isUniqueViolation(error)) {
    return NextResponse.json({ error: "That record already exists.", code: "conflict" }, { status: 409 });
  }
  console.error("[api]", error);
  return NextResponse.json({ error: "Something went wrong.", code: "server_error" }, { status: 500 });
}

export async function auth(): Promise<SessionContext> {
  const session = await getSession();
  if (!session) throw new ApiError("You must be signed in.", 401, "unauthorized");
  if (session.user.isBlocked) throw new ApiError("This account has been suspended.", 403, "blocked");
  return session;
}

/**
 * When REQUIRE_2FA applies to this user and they haven't set it up yet, they
 * can only reach their own account endpoints (to turn it on) — nothing else.
 */
export function assertTwoFactorPolicy(session: SessionContext) {
  if (twoFactorSetupRequired(session)) {
    throw new ApiError(
      "Turn on two-factor authentication in Settings → Security before continuing.",
      403,
      "two_factor_required",
    );
  }
}

/** True for the Itekadeck platform owner (super admin). */
export function isPlatformOwner(session: SessionContext) {
  return session.user.role === "owner";
}

export type OrgScope = {
  orgId: number;
  /** Caller's role inside the active organisation: owner | admin | staff */
  role: string;
  isOrgOwner: boolean;
  isPlatformOwner: boolean;
  /** owner/admin of the organisation (or the platform owner). */
  canManage: boolean;
};

/**
 * Resolves the caller's active organisation and enforces membership.
 * Every tenant-owned read/write must go through this, and every query must
 * filter on the returned `orgId` — it comes from the session, never the body.
 */
export function requireOrg(session: SessionContext, options: { write?: boolean } = {}): OrgScope {
  assertTwoFactorPolicy(session);
  const orgId = session.org?.id ?? 0;
  if (!orgId) throw new ApiError("You are not a member of any organisation yet.", 403, "no_org");
  const platformOwner = isPlatformOwner(session);
  if (options.write && session.org.status === "suspended" && !platformOwner) {
    throw new ApiError(
      "This organisation is suspended. Contact Itekadeck support to reactivate it.",
      403,
      "org_suspended",
    );
  }
  const role = session.org?.role ?? "staff";
  return {
    orgId,
    role,
    isOrgOwner: role === "owner",
    isPlatformOwner: platformOwner,
    canManage: role === "owner" || role === "admin" || platformOwner,
  };
}

/** Owner/admin-only actions inside an organisation. */
export function requireManager(session: SessionContext, options: { write?: boolean } = { write: true }): OrgScope {
  const scope = requireOrg(session, options);
  if (!scope.canManage) {
    throw new ApiError("Only organisation owners and admins can do that.", 403, "forbidden");
  }
  return scope;
}

/**
 * Role + product check for a write: the caller's role must grant the
 * permission and the company must use a product it belongs to.
 */
export function requirePermission(session: SessionContext, permission: Permission): OrgScope {
  const scope = requireOrg(session, { write: true });
  if (!scope.isPlatformOwner && !roleCan(scope.role, permission)) {
    throw new ApiError(`Your role (${roleLabel(scope.role)}) can't do that. Ask an owner or admin.`, 403, "forbidden");
  }
  const needs = PERMISSION_PRODUCTS[permission];
  if (needs) assertProduct(session, ...needs);
  return scope;
}

/** The company must use at least one of these Itekadeck products. */
export function assertProduct(session: SessionContext, ...anyOf: ProductKey[]) {
  const products = session.org?.products ?? [];
  if (!anyOf.some((p) => products.includes(p))) {
    const names = anyOf.map((p) => PRODUCTS[p].name).join(" or ");
    throw new ApiError(`Your company doesn't use ${names}. Add it in Settings → Your platform.`, 403, "product_disabled");
  }
}

/** Platform-owner-only actions (Itekadeck super admin). */
export function assertOwner(session: SessionContext) {
  assertTwoFactorPolicy(session);
  if (!isPlatformOwner(session)) {
    throw new ApiError("Only the platform owner can do that.", 403, "forbidden");
  }
}

/** Tenant condition for a table with an `organizationId` column. */
export function inOrg(table: { organizationId: PgColumn }, orgId: number): SQL {
  return eq(table.organizationId, orgId);
}

export function assertModule(session: SessionContext, module: keyof typeof PLANS.free.modules) {
  if (session.entitlements.isOwner) return;
  if (!session.entitlements.modules[module]) {
    const labels: Record<string, string> = {
      purchases: "purchase orders",
      stockAdjustments: "stock adjustments",
      reports: "reports",
      teamManagement: "team management",
      dataExport: "data export",
      onlineShop: "the online shop",
      ai: "AI features",
    };
    throw new ApiError(
      `The ${session.entitlements.planName} plan does not include ${labels[module] ?? String(module)}. Upgrade to unlock it.`,
      402,
      "plan_upgrade",
    );
  }
}

export async function assertWithinLimit(
  session: SessionContext,
  kind: "products" | "customers" | "salesPerMonth" | "users" | "vehicles",
  exec: Executor = db,
) {
  if (session.entitlements.isOwner) return;
  const limit = session.entitlements.limits[kind];
  const orgId = session.org?.id ?? 0;
  let used = 0;
  if (kind === "products") {
    const [row] = await exec.select({ value: count() }).from(products).where(eq(products.organizationId, orgId));
    used = Number(row?.value ?? 0);
  } else if (kind === "customers") {
    const [row] = await exec.select({ value: count() }).from(customers).where(eq(customers.organizationId, orgId));
    used = Number(row?.value ?? 0);
  } else if (kind === "vehicles") {
    const [row] = await exec.select({ value: count() }).from(vehicles).where(eq(vehicles.organizationId, orgId));
    used = Number(row?.value ?? 0);
  } else if (kind === "users") {
    const [row] = await exec
      .select({ value: count() })
      .from(memberships)
      .where(eq(memberships.organizationId, orgId));
    used = Number(row?.value ?? 0);
  } else {
    const [row] = await exec
      .select({ value: count() })
      .from(sales)
      .where(and(eq(sales.organizationId, orgId), gte(sales.soldAt, startOfMonthUtc()), eq(sales.status, "paid")));
    used = Number(row?.value ?? 0);
  }
  if (used >= limit) {
    const what =
      kind === "salesPerMonth" ? "sales this month" : kind === "users" ? "team members" : kind;

    throw new ApiError(
      `You've reached the ${PLANS[session.entitlements.plan].name} limit of ${limit.toLocaleString("en-US")} ${what}. Upgrade your plan to continue.`,
      402,
      "plan_limit",
    );
  }
}

export function startOfMonthUtc(now = new Date()) {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
}

/** Largest JSON body accepted by default (photo uploads raise it). */
export const MAX_JSON_BYTES = 64 * 1024;

/**
 * Reads a JSON object body, refusing anything over `maxBytes` *while streaming*
 * so an oversized request can't exhaust memory.
 */
export async function readJson<T>(request: Request, maxBytes = MAX_JSON_BYTES): Promise<T> {
  const declared = Number(request.headers.get("content-length") ?? 0);
  if (declared > maxBytes) throw new ApiError("That request is too large.", 413, "payload_too_large");
  let text = "";
  try {
    if (request.body) {
      const reader = request.body.getReader();
      const decoder = new TextDecoder();
      let size = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > maxBytes) {
          await reader.cancel().catch(() => undefined);
          throw new ApiError("That request is too large.", 413, "payload_too_large");
        }
        text += decoder.decode(value, { stream: true });
      }
      text += decoder.decode();
    }
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError("Invalid request body.", 400, "bad_request");
  }
  try {
    const body = JSON.parse(text) as unknown;
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error("not an object");
    return body as T;
  } catch {
    throw new ApiError("Invalid request body.", 400, "bad_request");
  }
}

/** Parses a positive integer route id or throws 400. */
export function parseId(value: string, label = "id") {
  if (!/^\d{1,10}$/.test(value)) throw new ApiError(`Invalid ${label}.`, 400, "bad_request");
  const n = Number(value);
  if (!Number.isSafeInteger(n) || n <= 0) throw new ApiError(`Invalid ${label}.`, 400, "bad_request");
  return n;
}

export function requireString(value: unknown, field: string, max = 200) {
  if (typeof value !== "string" || !value.trim()) {
    throw new ApiError(`${field} is required.`, 422, "validation");
  }
  return value.trim().slice(0, max);
}

export function optionalString(value: unknown, max = 400) {
  if (value === null || value === undefined) return null;
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, max) : null;
}

export const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

export function normaliseEmail(value: unknown) {
  const email = requireString(value, "Email", 200).toLowerCase();
  if (!EMAIL_RE.test(email)) throw new ApiError("Enter a valid email address.", 422, "validation");
  return email;
}

/** Money in major units ("12.50", 12.5) → integer cents. Rejects negatives. */
export function parseMoney(value: unknown) {
  if (value === null || value === undefined || value === "") return 0;
  const raw = String(value).replace(/[^0-9.-]/g, "");
  if (!raw) return 0;
  const n = Number.parseFloat(raw);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.round(n * 100));
}

export function toInt(value: unknown, fallback = 0) {
  const n = typeof value === "number" ? value : Number.parseInt(String(value ?? ""), 10);
  return Number.isFinite(n) ? Math.trunc(n) : fallback;
}

/** Clamps to a safe non-negative int32 (all money/quantity columns are int). */
export function boundedInt(value: unknown, { min = 0, max = 2_000_000_000, fallback = 0 } = {}) {
  return Math.min(max, Math.max(min, toInt(value, fallback)));
}

export function reference(prefix: string) {
  const stamp = Date.now().toString(36).toUpperCase().slice(-5);
  const rand = Math.random().toString(36).toUpperCase().slice(2, 6).padEnd(4, "0");
  return `${prefix}-${stamp}${rand}`;
}

export async function logActivity(
  orgId: number,
  userId: number,
  actorName: string,
  action: string,
  entity: string,
  detail: string,
) {
  if (!orgId) return;
  try {
    await db.insert(activityLog).values({
      organizationId: orgId,
      userId,
      actorName: actorName.slice(0, 160),
      action,
      entity,
      detail: detail.slice(0, 1000),
    });
  } catch (error) {
    console.warn("[activity] could not record activity:", error instanceof Error ? error.message : error);
  }
}

/* ------------------------------------------------------------------ */
/* Rate limiting (persistent — see lib/rate-limit.ts)                  */
/* ------------------------------------------------------------------ */

export { assertUnderLimit, clearLimit, rateLimit, recordHit } from "@/lib/rate-limit";

export function clientIp(request: Request) {
  return ipFromHeaders(request.headers);
}
