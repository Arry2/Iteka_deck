/**
 * Platform-wide settings the platform owner controls: the Itekadeck support
 * contact shown everywhere, plan prices, and per-company plan discounts.
 * Server-only.
 */
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { platformSettings } from "@/db/schema";
import { PLANS, type PlanId } from "@/lib/plans";

export const DEFAULT_SUPPORT = { phone: "0785193454", email: "itekadeck@gmail.com" } as const;
/** Shown on every company website, invoice and email. Not editable by companies. */
export const POWERED_BY = "Powered by Itekadeck 2026";

export type PlanPrices = Record<PlanId, { monthlyCents: number; yearlyCents: number }>;
export type PlatformInfo = {
  support: { phone: string; email: string };
  prices: PlanPrices;
};

type Row = typeof platformSettings.$inferSelect;
/** Last value read — used only where an email is built without waiting on the database. */
let cache: { at: number; value: PlatformInfo } | null = null;

function fromRow(row: Row | undefined): PlatformInfo {
  const pick = (v: number | null | undefined, fallback: number) => (typeof v === "number" && v >= 0 ? v : fallback);
  return {
    support: {
      phone: row?.supportPhone?.trim() || DEFAULT_SUPPORT.phone,
      email: row?.supportEmail?.trim() || DEFAULT_SUPPORT.email,
    },
    prices: {
      free: { monthlyCents: 0, yearlyCents: 0 },
      pro: {
        monthlyCents: pick(row?.proMonthlyCents, PLANS.pro.monthlyCents),
        yearlyCents: pick(row?.proYearlyCents, PLANS.pro.yearlyCents),
      },
      business: {
        monthlyCents: pick(row?.businessMonthlyCents, PLANS.business.monthlyCents),
        yearlyCents: pick(row?.businessYearlyCents, PLANS.business.yearlyCents),
      },
    },
  };
}

/**
 * Current platform settings, read fresh each time (one tiny row) so a price the
 * owner changes shows everywhere at once. Falls back to the defaults if the
 * database isn't reachable.
 */
export async function getPlatform(): Promise<PlatformInfo> {
  try {
    const [row] = await db.select().from(platformSettings).where(eq(platformSettings.id, 1)).limit(1);
    cache = { at: Date.now(), value: fromRow(row) };
  } catch {
    return cache?.value ?? fromRow(undefined);
  }
  return cache.value;
}

/** Support contact without waiting on the database: the last value read, or the default. */
export function supportNow(): { phone: string; email: string } {
  return cache?.value.support ?? { ...DEFAULT_SUPPORT };
}

/** Platform owner only (checked by the caller). */
export async function updatePlatform(patch: Partial<Omit<Row, "id" | "updatedAt">>) {
  const [row] = await db.select({ id: platformSettings.id }).from(platformSettings).where(eq(platformSettings.id, 1)).limit(1);
  if (row) await db.update(platformSettings).set({ ...patch, updatedAt: new Date() }).where(eq(platformSettings.id, 1));
  else await db.insert(platformSettings).values({ id: 1, ...patch });
  cache = null;
  return getPlatform();
}

export type OrgDiscount = { percent: number; endsAt: Date | null; note: string | null };

/** The company's plan discount, if it's still running. */
export function activeDiscount(
  org: { discountPercent?: number | null; discountEndsAt?: Date | string | null; discountNote?: string | null },
  now = Date.now(),
): OrgDiscount | null {
  const percent = Math.max(0, Math.min(90, Number(org.discountPercent ?? 0)));
  if (!percent) return null;
  const endsAt = org.discountEndsAt ? new Date(org.discountEndsAt) : null;
  if (endsAt && endsAt.getTime() <= now) return null;
  return { percent, endsAt, note: org.discountNote ?? null };
}

/** What a company pays for a plan: list price, its discount, and the final amount. */
export function quotePlan(prices: PlanPrices, plan: PlanId, cycle: "monthly" | "yearly", discount: OrgDiscount | null) {
  const listCents = cycle === "yearly" ? prices[plan].yearlyCents : prices[plan].monthlyCents;
  const percent = listCents > 0 ? (discount?.percent ?? 0) : 0;
  const cents = Math.round((listCents * (100 - percent)) / 100);
  return { listCents, discountPercent: percent, cents };
}
