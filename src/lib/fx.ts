import "server-only";

/**
 * Exchange rates per company: how much one unit of a foreign currency is worth
 * in the company's own currency (1 USD = 1,452.37 RWF).
 *
 * "market" rates are refreshed automatically (daily job, or the Update button)
 * from open.er-api.com, a free service with no key. A rate the company types in
 * becomes "manual" and is never overwritten — use it for the bank's or BNR's
 * official rate.
 */
import { and, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { exchangeRates, organizations, settings, type ExchangeRate } from "@/db/schema";
import { insertReturning } from "@/db/crud";
import { ApiError } from "@/lib/api-helpers";
import { CURRENCIES } from "@/lib/format";

export const DEFAULT_FOREIGN = ["USD", "EUR", "GBP", "KES", "UGX", "TZS"];
const FEED = process.env.FX_FEED_URL || "https://open.er-api.com/v6/latest";

export const isCurrency = (c: unknown): c is string => (CURRENCIES as readonly string[]).includes(String(c));

/** Parses a rate the person typed ("1,452.37") into a clean decimal string. */
export function cleanRate(raw: unknown): string {
  const n = Number(String(raw ?? "").replace(/[\s,]/g, ""));
  if (!Number.isFinite(n) || n <= 0 || n > 1e9) throw new ApiError("Enter a rate greater than zero.", 422, "validation");
  return String(Number(n.toPrecision(10)));
}

/** foreign cents → company cents */
export const toBaseCents = (foreignCents: number, rate: string | number) => Math.round(foreignCents * Number(rate));
/** company cents → foreign cents */
export const toForeignCents = (baseCents: number, rate: string | number) => Math.round(baseCents / Number(rate));

export async function listRates(orgId: number): Promise<ExchangeRate[]> {
  return db.select().from(exchangeRates).where(eq(exchangeRates.organizationId, orgId));
}

export async function rateFor(orgId: number, currency: string): Promise<string | null> {
  const [row] = await db
    .select({ rate: exchangeRates.rate })
    .from(exchangeRates)
    .where(and(eq(exchangeRates.organizationId, orgId), eq(exchangeRates.currency, currency)))
    .limit(1);
  return row?.rate ?? null;
}

async function baseCurrency(orgId: number) {
  const [org] = await db.select({ currency: organizations.currency }).from(organizations).where(eq(organizations.id, orgId)).limit(1);
  return org?.currency ?? "USD";
}

/** Rates of the given foreign currencies, from the market feed (1 foreign = x base). */
async function fetchMarket(base: string, wanted: string[]): Promise<Record<string, string>> {
  const res = await fetch(`${FEED}/${encodeURIComponent(base)}`, { signal: AbortSignal.timeout(10_000), cache: "no-store" }).catch(() => null);
  if (!res?.ok) throw new ApiError("Couldn't reach the exchange-rate service. Try again later, or type the rate in.", 502, "fx_unreachable");
  const data = (await res.json().catch(() => ({}))) as { result?: string; rates?: Record<string, number> };
  if (data.result !== "success" || !data.rates) throw new ApiError("The exchange-rate service didn't answer properly. Type the rate in instead.", 502, "fx_bad");
  const out: Record<string, string> = {};
  for (const c of wanted) {
    const perBase = data.rates[c];
    if (perBase && perBase > 0) out[c] = String(Number((1 / perBase).toPrecision(10)));
  }
  return out;
}

/** Updates every "market" rate of a company (adding the usual currencies the first time). */
export async function refreshMarketRates(orgId: number) {
  const base = await baseCurrency(orgId);
  const rows = await listRates(orgId);
  const tracked = rows.length ? rows.map((r) => r.currency) : DEFAULT_FOREIGN.filter((c) => c !== base);
  const market = await fetchMarket(base, tracked);
  const now = new Date();
  let updated = 0;
  for (const currency of tracked) {
    const rate = market[currency];
    if (!rate) continue;
    const row = rows.find((r) => r.currency === currency);
    if (row?.source === "manual") continue;
    if (row) {
      await db.update(exchangeRates).set({ rate, source: "market", updatedAt: now }).where(and(eq(exchangeRates.id, row.id), eq(exchangeRates.organizationId, orgId)));
    } else {
      await insertReturning(exchangeRates, { organizationId: orgId, currency, rate, source: "market", updatedAt: now });
    }
    updated++;
  }
  return { base, updated };
}

/** Daily job: refreshes market rates for companies that use foreign currencies. */
export async function refreshAllMarketRates() {
  const orgIds = [...new Set((await db.select({ id: exchangeRates.organizationId }).from(exchangeRates).where(eq(exchangeRates.source, "market"))).map((r) => r.id))];
  let done = 0;
  for (const id of orgIds) {
    try {
      await refreshMarketRates(id);
      done++;
    } catch {
      /* the feed is down: try again tomorrow */
    }
  }
  return done;
}

export async function setManualRate(orgId: number, currency: string, rawRate: unknown) {
  if (!isCurrency(currency)) throw new ApiError("Choose a currency from the list.", 422, "validation");
  if (currency === (await baseCurrency(orgId))) throw new ApiError("That is already your company currency.", 422, "validation");
  const rate = cleanRate(rawRate);
  const [row] = await db.select({ id: exchangeRates.id }).from(exchangeRates).where(and(eq(exchangeRates.organizationId, orgId), eq(exchangeRates.currency, currency))).limit(1);
  if (row) await db.update(exchangeRates).set({ rate, source: "manual", updatedAt: new Date() }).where(eq(exchangeRates.id, row.id));
  else await insertReturning(exchangeRates, { organizationId: orgId, currency, rate, source: "manual", updatedAt: new Date() });
}

/** Back to the automatic market rate (fetched now). */
export async function applyMarketRate(orgId: number, currency: string) {
  if (!isCurrency(currency)) throw new ApiError("Choose a currency from the list.", 422, "validation");
  const base = await baseCurrency(orgId);
  if (currency === base) throw new ApiError("That is already your company currency.", 422, "validation");
  const market = await fetchMarket(base, [currency]);
  if (!market[currency]) throw new ApiError("No market rate is available for that currency.", 422, "validation");
  const [row] = await db.select({ id: exchangeRates.id }).from(exchangeRates).where(and(eq(exchangeRates.organizationId, orgId), eq(exchangeRates.currency, currency))).limit(1);
  if (row) await db.update(exchangeRates).set({ rate: market[currency], source: "market", updatedAt: new Date() }).where(eq(exchangeRates.id, row.id));
  else await insertReturning(exchangeRates, { organizationId: orgId, currency, rate: market[currency], source: "market", updatedAt: new Date() });
}

export async function removeRate(orgId: number, currency: string) {
  await db.delete(exchangeRates).where(and(eq(exchangeRates.organizationId, orgId), eq(exchangeRates.currency, currency)));
}

/** Rates for the currencies a company shows on its website. */
export async function shopRates(orgId: number): Promise<Array<{ currency: string; rate: string }>> {
  const [row] = await db.select({ list: settings.shopCurrencies }).from(settings).where(eq(settings.organizationId, orgId)).limit(1);
  const wanted = (row?.list ?? "").split(",").map((c) => c.trim()).filter(isCurrency);
  if (!wanted.length) return [];
  const rows = await db
    .select({ currency: exchangeRates.currency, rate: exchangeRates.rate })
    .from(exchangeRates)
    .where(and(eq(exchangeRates.organizationId, orgId), inArray(exchangeRates.currency, wanted)));
  return wanted.map((c) => rows.find((r) => r.currency === c)).filter((r): r is { currency: string; rate: string } => Boolean(r));
}
