import "server-only";

import { and, asc, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { memberships, organizations, products, settings, users, vehicles } from "@/db/schema";
import { asPlanId, PLANS } from "@/lib/plans";
import { parseProducts } from "@/lib/access";
import { mediaFor, mediaUrl } from "@/lib/media";
import { effectiveCents } from "@/lib/pricing";

/**
 * Public storefront data. Only what a visitor may see: no cost prices, no
 * exact stock counts above a small threshold, nothing from other tenants.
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
    brandColor: /^#[0-9a-fA-F]{6}$/.test(config.brandColor ?? "") ? config.brandColor! : "#4f46e5",
    logoUrl: mediaUrl(config.logoMediaId),
    phone: config.phone,
    email: config.email,
    address: config.address,
    taxRate: config.taxRate,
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
    // Exact count only when it's low, so competitors can't read your stock.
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
      dailyRateCents: vehicles.dailyRateCents,
      driverDailyCents: vehicles.driverDailyCents,
      depositCents: vehicles.depositCents,
      saleDailyRateCents: vehicles.saleDailyRateCents,
      saleEndsAt: vehicles.saleEndsAt,
    })
    .from(vehicles)
    .where(and(eq(vehicles.organizationId, orgId), eq(vehicles.shopPublished, true), eq(vehicles.status, "available")))
    .orderBy(asc(vehicles.dailyRateCents));
  const photos = await mediaFor(orgId, "vehicle", rows.map((r) => r.id));
  return rows.map(({ saleDailyRateCents, saleEndsAt, dailyRateCents, ...v }) => {
    const rate = effectiveCents(dailyRateCents, saleDailyRateCents, saleEndsAt);
    return { ...v, regularDailyRateCents: dailyRateCents, dailyRateCents: rate, saleEndsAt: rate < dailyRateCents ? saleEndsAt : null, photos: (photos.get(v.id) ?? []).map((m) => m.url) };
  });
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
