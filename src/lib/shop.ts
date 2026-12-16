import "server-only";

import { and, asc, eq, gt, inArray } from "drizzle-orm";
import { db } from "@/db";
import { bookings, memberships, organizations, products, settings, users, vehicles } from "@/db/schema";
import { HOLDING_STATUSES } from "@/lib/fleet";
import { asPlanId, PLANS } from "@/lib/plans";
import { parseProducts } from "@/lib/access";
import { mediaFor, mediaUrl } from "@/lib/media";
import { effectiveCents } from "@/lib/pricing";
import { aiEnabled } from "@/lib/ai";

/**
 * Public storefront data. Only what a visitor may see: no cost prices, no
 * booking details, nothing from other tenants.
 */

const SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{0,78}[a-z0-9])?$/;

export async function loadStorefront(slugRaw: string) {
  const slug = String(slugRaw ?? "").toLowerCase();
  if (!SLUG_RE.test(slug)) return null;
  const [org] = await db.select().from(organizations).where(eq(organizations.slug, slug)).limit(1);
  if (!org || org.status !== "active") return null;
  if (!PLANS[asPlanId(org.plan)].modules.onlineShop) return null;
  const [config] = await db.select().from(settings).where(eq(settings.organizationId, org.id)).limit(1);
  const products = parseProducts(org.products);
  // Each section needs its product: the shop needs Itekadeck Shop, hire needs Itekadeck Logistics.
  const shopEnabled = Boolean(config?.shopEnabled) && products.includes("shop");
  const rentalsEnabled = Boolean(config?.rentalsEnabled) && products.includes("logistics");
  if (!config || (!shopEnabled && !rentalsEnabled)) return null;
  return {
    org: { id: org.id, name: config.companyName || org.name, slug: org.slug, currency: org.currency },
    shopEnabled,
    rentalsEnabled,
    tagline: config.shopTagline,
    headline: config.shopHeadline,
    about: config.shopAbout,
    paymentInstructions: config.shopPaymentInstructions,
    brandColor: /^#[0-9a-fA-F]{6}$/.test(config.brandColor ?? "") ? config.brandColor! : "#0f766e",
    logoUrl: mediaUrl(config.logoMediaId),
    phone: config.phone,
    email: config.email,
    address: config.address,
    taxRate: config.taxRate,
    /** Company WhatsApp (international digits) for the chat button; ordering only when switched on. */
    whatsapp: config.whatsappNumber || null,
    whatsappOrdering: Boolean(config.whatsappOrdering && config.whatsappNumber),
    /** The AI chat helper is shown (plan includes AI, the company left it on, AI is set up). */
    aiHelper: Boolean(config.aiStorefrontHelper) && PLANS[asPlanId(org.plan)].modules.ai && aiEnabled(),
  };
}

export type Storefront = NonNullable<Awaited<ReturnType<typeof loadStorefront>>>;

/** Shown as "Only N left" at or below this; higher stock is just "In stock". */
export const LOW_STOCK_SHOWN = 5;

export async function publicProducts(orgId: number) {
  const rows = await db
    .select({
      id: products.id,
      sku: products.sku,
      name: products.name,
      category: products.category,
      description: products.description,
      unit: products.unit,
      priceCents: products.priceCents,
      salePriceCents: products.salePriceCents,
      saleEndsAt: products.saleEndsAt,
      stockQty: products.stockQty,
      taxType: products.taxType,
    })
    .from(products)
    .where(and(eq(products.organizationId, orgId), eq(products.shopPublished, true), eq(products.status, "active")))
    .orderBy(asc(products.category), asc(products.name));
  const photos = await mediaFor(orgId, "product", rows.map((r) => r.id));
  return rows.map(({ stockQty, priceCents, salePriceCents, saleEndsAt, ...p }) => ({
    ...p,
    regularPriceCents: priceCents,
    priceCents: effectiveCents(priceCents, salePriceCents, saleEndsAt),
    saleEndsAt: effectiveCents(priceCents, salePriceCents, saleEndsAt) < priceCents ? saleEndsAt : null,
    photos: (photos.get(p.id) ?? []).map((m) => m.url),
    inStock: stockQty > 0,
    /** How many can be ordered now (shown as "N in stock"). */
    stock: Math.max(0, stockQty),
    left: stockQty > 0 && stockQty <= LOW_STOCK_SHOWN ? stockQty : null,
    maxQty: Math.max(0, Math.min(stockQty, 100)),
  }));
}

export type PublicProduct = Awaited<ReturnType<typeof publicProducts>>[number];

export async function publicVehicles(orgId: number) {
  const rows = await db
    .select({
      id: vehicles.id,
      name: vehicles.name,
      type: vehicles.type,
      make: vehicles.make,
      model: vehicles.model,
      year: vehicles.year,
      seats: vehicles.seats,
      capacityKg: vehicles.capacityKg,
      transmission: vehicles.transmission,
      fuel: vehicles.fuel,
      color: vehicles.color,
      description: vehicles.description,
      dailyRateCents: vehicles.dailyRateCents,
      driverDailyCents: vehicles.driverDailyCents,
      depositCents: vehicles.depositCents,
      saleDailyRateCents: vehicles.saleDailyRateCents,
      saleEndsAt: vehicles.saleEndsAt,
    })
    .from(vehicles)
    .where(and(eq(vehicles.organizationId, orgId), eq(vehicles.shopPublished, true), eq(vehicles.status, "available")))
    .orderBy(asc(vehicles.dailyRateCents));
  const [photos, freeAt] = await Promise.all([mediaFor(orgId, "vehicle", rows.map((r) => r.id)), nextFreeTimes(orgId, rows.map((r) => r.id))]);
  return rows.map(({ saleDailyRateCents, saleEndsAt, dailyRateCents, ...v }) => {
    const rate = effectiveCents(dailyRateCents, saleDailyRateCents, saleEndsAt);
    const free = freeAt.get(v.id) ?? null;
    return {
      ...v,
      regularDailyRateCents: dailyRateCents,
      dailyRateCents: rate,
      saleEndsAt: rate < dailyRateCents ? saleEndsAt : null,
      photos: (photos.get(v.id) ?? []).map((m) => m.url),
      /** Out on hire (or held for a hire) right now. */
      hiredNow: free !== null,
      /** When it's back, if it's out now (back-to-back hires are followed through). */
      freeAt: free ? free.toISOString() : null,
    };
  });
}

/**
 * For each vehicle that is held right now, when it becomes free — following
 * back-to-back bookings (gaps under 2 hours count as still busy). Only times
 * leave this function, never who booked.
 */
async function nextFreeTimes(orgId: number, vehicleIds: number[], now = new Date()) {
  const out = new Map<number, Date>();
  if (!vehicleIds.length) return out;
  const rows = await db
    .select({ vehicleId: bookings.vehicleId, startAt: bookings.startAt, endAt: bookings.endAt })
    .from(bookings)
    .where(and(eq(bookings.organizationId, orgId), inArray(bookings.vehicleId, vehicleIds), inArray(bookings.status, [...HOLDING_STATUSES]), gt(bookings.endAt, now)))
    .orderBy(asc(bookings.startAt))
    .limit(2000);
  const GAP = 2 * 3600_000;
  const byVehicle = new Map<number, typeof rows>();
  for (const r of rows) byVehicle.set(r.vehicleId, [...(byVehicle.get(r.vehicleId) ?? []), r]);
  for (const [id, list] of byVehicle) {
    let t = now.getTime();
    let busy = false;
    for (const b of list) {
      if (b.startAt.getTime() > t + (busy ? GAP : 0)) break;
      if (b.endAt.getTime() > t) {
        t = b.endAt.getTime();
        busy = true;
      }
    }
    if (busy) out.set(id, new Date(t));
  }
  return out;
}

export type PublicVehicle = Awaited<ReturnType<typeof publicVehicles>>[number];

/** Owners and admins of the organisation — who gets "new order" emails. */
export async function orgManagers(orgId: number) {
  return db
    .select({ email: users.email, name: users.name })
    .from(memberships)
    .innerJoin(users, eq(users.id, memberships.userId))
    .where(and(eq(memberships.organizationId, orgId), inArray(memberships.role, ["owner", "admin"])));
}
