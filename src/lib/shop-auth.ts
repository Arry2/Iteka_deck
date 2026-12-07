import "server-only";

import { createHash, randomBytes } from "node:crypto";
import { and, eq, gt, lt } from "drizzle-orm";
import { cookies } from "next/headers";
import { db } from "@/db";
import { shopCustomers, shopSessions } from "@/db/schema";

/**
 * Website customer accounts. Completely separate from staff accounts:
 * their own table, sessions and cookie (one per company), so a shopper can
 * never reach the dashboard, and one company's customers are never another's.
 */

const DAYS = 30;
const hash = (token: string) => createHash("sha256").update(token).digest("hex");

export function shopCookieName(orgId: number) {
  return `${process.env.NODE_ENV === "production" ? "__Host-" : ""}itekadeck_shop_${orgId}`;
}

export async function createShopSession(orgId: number, shopCustomerId: number) {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + DAYS * 86400000);
  await db.insert(shopSessions).values({ token: hash(token), shopCustomerId, organizationId: orgId, expiresAt });
  (await cookies()).set(shopCookieName(orgId), token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    expires: expiresAt,
  });
  // Housekeeping: drop expired sessions now and then.
  if (Math.random() < 0.05) void db.delete(shopSessions).where(lt(shopSessions.expiresAt, new Date())).catch(() => {});
}

export async function destroyShopSession(orgId: number) {
  const jar = await cookies();
  const token = jar.get(shopCookieName(orgId))?.value;
  if (token) await db.delete(shopSessions).where(eq(shopSessions.token, hash(token)));
  jar.delete(shopCookieName(orgId));
}

/** The signed-in customer of this company's website, or null. */
export async function getShopper(orgId: number) {
  const token = (await cookies()).get(shopCookieName(orgId))?.value;
  if (!token) return null;
  const [row] = await db
    .select({ customer: shopCustomers })
    .from(shopSessions)
    .innerJoin(shopCustomers, eq(shopCustomers.id, shopSessions.shopCustomerId))
    .where(and(eq(shopSessions.token, hash(token)), eq(shopSessions.organizationId, orgId), gt(shopSessions.expiresAt, new Date())))
    .limit(1);
  if (!row || row.customer.organizationId !== orgId) return null;
  return row.customer;
}

export async function destroyAllShopSessions(shopCustomerId: number) {
  await db.delete(shopSessions).where(eq(shopSessions.shopCustomerId, shopCustomerId));
}

export const hashShopToken = hash;
