import "server-only";

import { and, desc, eq, inArray, isNull, ne, or, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  activityLog,
  customers,
  emailOutbox,
  memberships,
  organizations,
  payments,
  payoutAccounts,
  products,
  purchaseItems,
  purchases,
  payouts,
  saleItems,
  sales,
  settings,
  stockAdjustments,
  subscriptions,
  users,
  vehicles,
  bookings,
  discountCodes,
  shopCustomers,
  invoices,
  orderPayments,
} from "@/db/schema";
import { ensureSchema } from "@/db/bootstrap";
import { insertReturning } from "@/db/crud";
import { hashPassword } from "@/lib/auth";

function mulberry32(seed: number) {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const DEMO_PASSWORD = "password123";

const PRODUCT_SEED: Array<{
  sku: string;
  name: string;
  category: string;
  unit: string;
  cost: number;
  price: number;
  stock: number;
  reorder: number;
  description: string;
}> = [
  { sku: "AUD-HP-700", name: "Aurora Studio Headphones", category: "Audio", unit: "pcs", cost: 89, price: 199, stock: 64, reorder: 15, description: "Over-ear reference headphones with 40mm drivers." },
  { sku: "AUD-EB-220", name: "Pulse Wireless Earbuds", category: "Audio", unit: "pcs", cost: 34, price: 89, stock: 8, reorder: 20, description: "Bluetooth 5.3 earbuds with 28h charging case." },
  { sku: "AUD-SP-050", name: "Mesa Bluetooth Speaker", category: "Audio", unit: "pcs", cost: 42, price: 119, stock: 37, reorder: 12, description: "Portable speaker, IPX7 waterproof." },
  { sku: "CMP-KB-110", name: "Lumen Mechanical Keyboard", category: "Computing", unit: "pcs", cost: 56, price: 139, stock: 24, reorder: 10, description: "Hot-swappable 75% keyboard, gasket mount." },
  { sku: "CMP-MS-330", name: "Glide Ergonomic Mouse", category: "Computing", unit: "pcs", cost: 21, price: 59, stock: 91, reorder: 25, description: "Vertical ergonomic mouse, 6 buttons." },
  { sku: "CMP-MN-274", name: "Vista 27\" 4K Monitor", category: "Computing", unit: "pcs", cost: 268, price: 449, stock: 12, reorder: 6, description: "27-inch 4K IPS display with USB-C 90W." },
  { sku: "CMP-HB-090", name: "Nexus USB-C Dock", category: "Computing", unit: "pcs", cost: 47, price: 129, stock: 4, reorder: 10, description: "11-in-1 docking station, dual HDMI." },
  { sku: "PHN-CS-510", name: "Vertex Phone Case Pro", category: "Accessories", unit: "pcs", cost: 6, price: 29, stock: 210, reorder: 40, description: "Shock-absorbing case, MagSafe compatible." },
  { sku: "ACC-CB-020", name: "Braided Lightning Cable 2m", category: "Accessories", unit: "pcs", cost: 4, price: 19, stock: 320, reorder: 60, description: "Nylon braided charging cable." },
  { sku: "ACC-PW-150", name: "Volt 65W GaN Charger", category: "Accessories", unit: "pcs", cost: 18, price: 49, stock: 76, reorder: 20, description: "Compact GaN fast charger, 2 ports." },
  { sku: "HOM-CF-080", name: "Ember Smart Lamp", category: "Home", unit: "pcs", cost: 23, price: 69, stock: 52, reorder: 15, description: "Warm-dim smart lamp with app control." },
  { sku: "HOM-AU-140", name: "Nimbus Air Purifier", category: "Home", unit: "pcs", cost: 96, price: 229, stock: 9, reorder: 8, description: "HEPA-13 air purifier for rooms up to 40m²." },
  { sku: "OFF-CR-060", name: "Slate Standing Desk", category: "Office", unit: "pcs", cost: 288, price: 549, stock: 6, reorder: 4, description: "Electric sit-stand desk, 140x70cm." },
  { sku: "OFF-CH-210", name: "Axis Ergonomic Chair", category: "Office", unit: "pcs", cost: 172, price: 349, stock: 15, reorder: 6, description: "Mesh-back task chair with lumbar support." },
  { sku: "OFF-NT-030", name: "Felt Desk Mat", category: "Office", unit: "pcs", cost: 9, price: 34, stock: 118, reorder: 30, description: "Merino felt desk mat, 90x40cm." },
  { sku: "CAM-AC-440", name: "Orbit Action Camera 4K", category: "Photography", unit: "pcs", cost: 148, price: 329, stock: 18, reorder: 8, description: "4K60 action cam with gimbal stabilisation." },
  { sku: "CAM-TR-075", name: "Trail Aluminum Tripod", category: "Photography", unit: "pcs", cost: 38, price: 99, stock: 41, reorder: 12, description: "Carbon-alloy tripod, 1.6m max height." },
  { sku: "FIT-BD-180", name: "Pulse Fitness Band 5", category: "Wearables", unit: "pcs", cost: 27, price: 79, stock: 133, reorder: 35, description: "Heart-rate + SpO2 tracker, 14 day battery." },
  { sku: "FIT-SW-290", name: "Chrono Sport Watch", category: "Wearables", unit: "pcs", cost: 112, price: 259, stock: 3, reorder: 10, description: "GPS multisport watch, sapphire glass." },
  { sku: "KIT-US-010", name: "Trailhead Water Bottle 1L", category: "Outdoor", unit: "pcs", cost: 7, price: 24, stock: 240, reorder: 50, description: "Insulated stainless steel bottle." },
];

const CUSTOMER_SEED: Array<{
  name: string;
  email: string;
  phone: string;
  company: string;
  address: string;
  tier: string;
  notes: string;
}> = [
  { name: "Amara Osei", email: "amara.osei@brightloop.io", phone: "+1 415 220 8841", company: "Brightloop Studio", address: "410 Harrison St, San Francisco, CA", tier: "vip", notes: "Prefers quarterly invoices. Net-30 terms." },
  { name: "Daniel Whitfield", email: "daniel@whitfieldco.com", phone: "+1 212 555 0197", company: "Whitfield & Co", address: "88 Pine Street, New York, NY", tier: "regular", notes: "Repeat buyer of office equipment." },
  { name: "Priya Raghunathan", email: "priya.r@nimbuslabs.dev", phone: "+1 206 771 3390", company: "Nimbus Labs", address: "1201 2nd Ave, Seattle, WA", tier: "vip", notes: "Procurement lead — always order in bulk." },
  { name: "Marcus Lindqvist", email: "marcus@lindqvist.se", phone: "+46 8 555 1290", company: "Lindqvist Retail AB", address: "Sveavägen 44, Stockholm", tier: "regular", notes: "EU shipping, VAT registered." },
  { name: "Sofia Marchetti", email: "sofia.marchetti@gmail.com", phone: "+39 02 3655 8877", company: "", address: "Via Torino 21, Milan", tier: "lead", notes: "Requested catalogue for wearables." },
  { name: "Tobias Fischer", email: "t.fischer@fischerlogistics.de", phone: "+49 30 5557 2210", company: "Fischer Logistics", address: "Chausseestraße 18, Berlin", tier: "regular", notes: "Ships to warehouse, needs pallet pricing." },
  { name: "Grace Adeyemi", email: "grace@adeyemiventures.com", phone: "+234 802 555 1188", company: "Adeyemi Ventures", address: "14 Adeola Odeku, Lagos", tier: "vip", notes: "High volume accessories reseller." },
  { name: "Elena Petrova", email: "elena.petrova@orbitgroup.ru", phone: "+7 495 555 3322", company: "Orbit Group", address: "Tverskaya 9, Moscow", tier: "regular", notes: "Contract renewal due in March." },
  { name: "Jonah Beck", email: "jonah.beck@outlook.com", phone: "+1 512 554 7781", company: "", address: "904 Rio Grande St, Austin, TX", tier: "lead", notes: "Small studio, price sensitive." },
  { name: "Yuki Tanaka", email: "yuki.tanaka@sakuragumi.jp", phone: "+81 3 5555 8821", company: "Sakura Gumi KK", address: "3-2 Shibuya, Tokyo", tier: "regular", notes: "Requires JP language invoices." },
  { name: "Noah Kessler", email: "noah@kesslercreative.co", phone: "+1 503 220 6612", company: "Kessler Creative", address: "1100 SE Hawthorne, Portland, OR", tier: "regular", notes: "Design agency — buys monitors and docks." },
  { name: "Isabela Ferreira", email: "isabela@ferreiradistrib.com.br", phone: "+55 11 3555 7712", company: "Ferreira Distribuidora", address: "Av. Paulista 1200, São Paulo", tier: "vip", notes: "Distributor, 12% volume discount agreed." },
  { name: "Omar Haddad", email: "omar.haddad@dunefx.ae", phone: "+971 4 555 9911", company: "Dune FX", address: "Sheikh Zayed Rd, Dubai", tier: "lead", notes: "Trial order in progress." },
  { name: "Chloe Bennett", email: "chloe.bennett@harborhouse.com", phone: "+1 617 555 2288", company: "Harbor House Hotels", address: "77 Atlantic Ave, Boston, MA", tier: "regular", notes: "Fit-out for 3 new hotel locations." },
];

const SUPPLIERS = [
  "Shenzhen Apex Electronics",
  "Pacific Rim Distribution",
  "Northgate Wholesale",
  "Eurotech Supply GmbH",
  "Meridian Trading Co",
];

export type SeedSummary = { seeded: boolean; users: number; sales: number };

/* ------------------------------------------------------------------ */
/* Configuration                                                       */
/* ------------------------------------------------------------------ */

/**
 * Demo data (two sample companies + accounts with the password
 * "password123") is great locally and dangerous in production. It is seeded
 * only into an EMPTY database, and only when SEED_DEMO_DATA=true — which is
 * the default outside production.
 */
export function demoDataEnabled() {
  const flag = process.env.SEED_DEMO_DATA?.trim().toLowerCase();
  if (flag === "true" || flag === "1") return true;
  if (flag === "false" || flag === "0") return false;
  return process.env.NODE_ENV !== "production";
}

/**
 * Each demo login sees only its own company — exactly like real customers.
 * The platform owner sees the admin console (plans, accounts, payouts) but is
 * not a member of any company, so it sees no company's sales or stock.
 */
export const DEMO_ACCOUNTS = [
  { email: "owner@saledeck.io", label: "Platform owner · admin console only" },
  { email: "dana@saledeck.io", label: "Owner · Northwind Traders (shop)" },
  { email: "ravi@saledeck.io", label: "Staff · Northwind Traders" },
  { email: "lena@saledeck.io", label: "Owner · Kigali Electronics (Starter)" },
  { email: "moses@saledeck.io", label: "Owner · Iteka Logistics (car & truck hire)" },
  { email: "nadia@saledeck.io", label: "Shop manager · Northwind (online shop only)" },
  { email: "eric@saledeck.io", label: "Dispatcher · Iteka Logistics (bookings only)" },
] as const;

/** Website customer accounts — each one belongs to a single company's site. */
export const DEMO_SHOPPERS = [
  { email: "amani@example.com", slug: "northwind", label: "Customer · Northwind shop" },
  { email: "amani@example.com", slug: "iteka-logistics", label: "Customer · Iteka booking site" },
] as const;

const DEMO_ORG_SLUGS = ["northwind", "kigali-electronics", "iteka-logistics"];

/**
 * Older demo data made the platform owner (and Lena) members of Northwind, so
 * they saw its sales. Remove those cross-company memberships from demo orgs.
 */
async function detachDemoCrossMemberships() {
  const demoOrgs = await db
    .select({ id: organizations.id, ownerUserId: organizations.ownerUserId })
    .from(organizations)
    .where(inArray(organizations.slug, DEMO_ORG_SLUGS));
  if (!demoOrgs.length) return;
  const platformOwners = await db.select({ id: users.id }).from(users).where(eq(users.role, "owner"));
  const [lena] = await db.select({ id: users.id }).from(users).where(eq(users.email, "lena@saledeck.io")).limit(1);
  const northwind = await db.select({ id: organizations.id }).from(organizations).where(eq(organizations.slug, "northwind")).limit(1);
  for (const org of demoOrgs) {
    const ids = platformOwners.map((u) => u.id).filter((id) => id !== org.ownerUserId);
    if (ids.length) {
      await db
        .delete(memberships)
        .where(and(eq(memberships.organizationId, org.id), inArray(memberships.userId, ids), ne(memberships.role, "owner")));
    }
  }
  if (lena && northwind[0]) {
    await db
      .delete(memberships)
      .where(and(eq(memberships.organizationId, northwind[0].id), eq(memberships.userId, lena.id), ne(memberships.role, "owner")));
  }
}

function slugify(name: string) {
  return (
    name
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 60) || "workspace"
  );
}

/**
 * Creates a fresh organisation (tenant) owned by `userId`, with its settings
 * row and a free subscription. Used by self-service signup.
 */
export async function createOrganisationForUser(
  userId: number,
  name: string,
  options: { currency?: string; exec?: typeof db; products?: string; contact?: { phone?: string | null; email?: string | null } } = {},
): Promise<number> {
  const exec = options.exec ?? db;
  const currency = options.currency ?? "USD";
  const slug = `${slugify(name)}-${Math.random().toString(36).slice(2, 8)}`;
  const org = await insertReturning(
    organizations,
    { name: name.slice(0, 160), slug, plan: "free", status: "active", currency, ownerUserId: userId, products: options.products ?? "sales" },
    exec,
  );
  await exec.insert(memberships).values({ organizationId: org.id, userId, role: "owner" });
  await exec.insert(settings).values({
    organizationId: org.id,
    companyName: org.name,
    currency,
    taxRate: 0,
    lowStockThreshold: 10,
    phone: options.contact?.phone ?? null,
    email: options.contact?.email ?? null,
  });
  await exec.insert(subscriptions).values({
    organizationId: org.id,
    userId,
    plan: "free",
    status: "active",
    billingCycle: "monthly",
    seats: 1,
  });
  return org.id;
}

/* ------------------------------------------------------------------ */
/* Entry point                                                         */
/* ------------------------------------------------------------------ */

let seedPromise: Promise<SeedSummary> | null = null;

/**
 * Guarantees the platform is ready to use: database, tables, platform owner
 * account (from env) and — in development — demo data. Called by the landing,
 * login and dashboard pages and the auth APIs, so simply starting the app is
 * enough to bring the database up.
 */
export function ensureSeeded() {
  if (!seedPromise) {
    seedPromise = ensureSchema()
      .then(() => ensurePlatformOwner())
      .then(() => detachDemoCrossMemberships().catch(() => {}))
      .then(() => (demoDataEnabled() ? runDemoSeed() : { seeded: false, users: 0, sales: 0 }))
      .then(async (summary) => {
        if (demoDataEnabled()) {
          await addMissingDemoCompanies().catch((error) => console.error("[seed] missing demo companies", error));
          await upgradeDemoShowcase().catch((error) => console.error("[seed] showcase", error));
          await upgradeDemoInvoices().catch((error) => console.error("[seed] invoices", error));
          await upgradeDemoContacts().catch((error) => console.error("[seed] contacts", error));
        }
        return summary;
      })
      .catch((error) => {
        seedPromise = null;
        throw error;
      });
  }
  return seedPromise;
}

/**
 * Creates (or promotes) the platform owner from PLATFORM_OWNER_EMAIL /
 * PLATFORM_OWNER_PASSWORD. The password is only used when the account is
 * first created; change it afterwards from Settings.
 */
async function ensurePlatformOwner() {
  const email = process.env.PLATFORM_OWNER_EMAIL?.trim().toLowerCase();
  if (!email) return;
  const [existing] = await db.select().from(users).where(eq(users.email, email)).limit(1);
  if (existing) {
    if (existing.role !== "owner") {
      await db.update(users).set({ role: "owner" }).where(eq(users.id, existing.id));
      console.log(`[seed] promoted ${email} to platform owner`);
    }
    return;
  }
  const password = process.env.PLATFORM_OWNER_PASSWORD ?? "";
  if (password.length < 12) {
    console.warn(
      "[seed] PLATFORM_OWNER_EMAIL is set but PLATFORM_OWNER_PASSWORD is missing or shorter than 12 characters — owner not created.",
    );
    return;
  }
  await db.insert(users).values({
    name: process.env.PLATFORM_OWNER_NAME?.trim() || "Platform Owner",
    email,
    passwordHash: hashPassword(password),
    role: "owner",
    emailVerifiedAt: new Date(),
    jobTitle: "Platform Owner",
    accent: "violet",
  });
  console.log(`[seed] created platform owner ${email}`);
}

async function runDemoSeed(): Promise<SeedSummary> {
  // Only ever seed an empty platform — never mix demo rows into real data.
  const [orgCount] = await db.select({ value: sql<number>`count(*)` }).from(organizations);
  if (Number(orgCount?.value ?? 0) > 0) return { seeded: false, users: 0, sales: 0 };
  const [existingDemo] = await db.select({ id: users.id }).from(users).where(eq(users.email, DEMO_ACCOUNTS[1].email)).limit(1);
  if (existingDemo) return { seeded: false, users: 0, sales: 0 };

  const rand = mulberry32(20260214);
  const pick = <T,>(arr: readonly T[]) => arr[Math.floor(rand() * arr.length)];
  const between = (min: number, max: number) => Math.floor(rand() * (max - min + 1)) + min;
  const passwordHash = hashPassword(DEMO_PASSWORD);
  const days = (n: number) => new Date(Date.now() - n * 86400000);

  /* ---------------- People ---------------- */
  const makeUser = (values: Omit<typeof users.$inferInsert, "passwordHash" | "emailVerifiedAt">) =>
    insertReturning(users, { ...values, passwordHash, emailVerifiedAt: new Date() });

  const [ownerByEnv] = await db.select().from(users).where(eq(users.role, "owner")).limit(1);
  const owner =
    ownerByEnv ??
    (await makeUser({ name: "Aristote", email: DEMO_ACCOUNTS[0].email, role: "owner", jobTitle: "Platform Owner", phone: "+250785193454", accent: "violet" }));
  const manager = await makeUser({ name: "Dana Whitmore", email: "dana@saledeck.io", role: "user", jobTitle: "Sales Manager", phone: "+250788000001", accent: "indigo" });
  const ae = await makeUser({ name: "Ravi Menon", email: "ravi@saledeck.io", role: "user", jobTitle: "Account Executive", phone: "+250788000002", accent: "sky" });
  const inv = await makeUser({ name: "Lena Brandt", email: "lena@saledeck.io", role: "user", jobTitle: "Inventory Specialist", phone: "+250788000003", accent: "emerald" });

  /* ---------------- Tenants ---------------- */
  const northwindOrg = await insertReturning(organizations, {
    name: "Northwind Traders",
    slug: "northwind",
    plan: "business",
    status: "active",
    currency: "USD",
    ownerUserId: manager.id,
  });
  const kigaliOrg = await insertReturning(organizations, {
    name: "Kigali Electronics",
    slug: "kigali-electronics",
    plan: "free",
    status: "active",
    currency: "RWF",
    ownerUserId: inv.id,
  });
  const northwind = northwindOrg.id;
  const kigali = kigaliOrg.id;

  await db.insert(memberships).values([
    { organizationId: northwind, userId: manager.id, role: "owner" },
    { organizationId: northwind, userId: ae.id, role: "staff" },
    { organizationId: kigali, userId: inv.id, role: "owner" },
  ]);

  await db.insert(settings).values([
    {
      organizationId: northwind,
      companyName: "Northwind Traders",
      currency: "USD",
      taxRate: 800,
      lowStockThreshold: 10,
      phone: DEMO_CONTACT.phone,
      email: DEMO_CONTACT.email,
      address: "KG 7 Ave, Kigali Heights, Kigali",
      shopEnabled: true,
      shopTagline: "Pro audio, computing and power equipment — delivered across Kigali.",
    },
    { organizationId: kigali, companyName: "Kigali Electronics", currency: "RWF", taxRate: 1800, lowStockThreshold: 5, phone: DEMO_CONTACT.phone, email: DEMO_CONTACT.email },
  ]);

  const periodEnd = (n: number) => new Date(Date.now() + n * 86400000);
  await db.insert(subscriptions).values([
    { organizationId: northwind, userId: manager.id, plan: "business", status: "active", billingCycle: "yearly", seats: 25, grantedByOwner: false, currentPeriodEnd: periodEnd(300) },
    { organizationId: kigali, userId: inv.id, plan: "free", status: "active", billingCycle: "monthly", seats: 1, grantedByOwner: false, currentPeriodEnd: null },
  ]);

  await db.insert(payments).values([
    { organizationId: northwind, userId: manager.id, plan: "business", billingCycle: "yearly", amountCents: 85900, method: "card", provider: "card", cardLast4: "4242", reference: "PAY-8F31QA", createdAt: days(65) },
    { organizationId: northwind, userId: manager.id, plan: "pro", billingCycle: "monthly", amountCents: 2900, method: "card", provider: "card", cardLast4: "1881", reference: "PAY-M3P0RT", createdAt: days(95) },
    { organizationId: northwind, userId: manager.id, plan: "pro", billingCycle: "monthly", amountCents: 2900, method: "mtn_momo", provider: "mtn_momo", payerPhone: "250788000001", reference: "PAY-QW7VV2", createdAt: days(125) },
  ]);

  /* ---------------- Catalogue ---------------- */
  await db.insert(products).values(
    PRODUCT_SEED.map((p) => ({
      organizationId: northwind,
      sku: p.sku,
      name: p.name,
      category: p.category,
      description: p.description,
      unit: p.unit,
      costCents: p.cost * 100,
      priceCents: p.price * 100,
      stockQty: p.stock,
      reorderLevel: p.reorder,
      status: "active",
      shopPublished: true,
    })),
  );
  // Kigali sells a few of the same items, in RWF, with its own SKUs and stock.
  await db.insert(products).values(
    PRODUCT_SEED.slice(0, 6).map((p) => ({
      organizationId: kigali,
      sku: p.sku,
      name: p.name,
      category: p.category,
      description: p.description,
      unit: p.unit,
      costCents: p.cost * 1300 * 100,
      priceCents: p.price * 1300 * 100,
      stockQty: Math.round(p.stock / 2),
      reorderLevel: p.reorder,
      status: "active",
    })),
  );
  await db.insert(customers).values([
    { organizationId: kigali, name: "Jean-Paul Habimana", email: "jp@habimana.rw", phone: "+250 788 555 101", company: "Habimana Retail", address: "KN 4 Ave, Kigali", tier: "regular", notes: "Pays by MoMo.", createdBy: inv.id },
    { organizationId: kigali, name: "Aline Uwase", email: "aline.uwase@gmail.com", phone: "+250 788 555 202", company: "", address: "Kimihurura, Kigali", tier: "lead", notes: "", createdBy: inv.id },
  ]);

  const northwindProducts = await db
    .select({ id: products.id, name: products.name, priceCents: products.priceCents, costCents: products.costCents })
    .from(products)
    .where(eq(products.organizationId, northwind));

  await db.insert(customers).values(
    CUSTOMER_SEED.map((c, i) => ({
      organizationId: northwind,
      ...c,
      createdBy: i % 2 === 0 ? ae.id : manager.id,
      createdAt: days(250 - i * 14),
    })),
  );
  const northwindCustomers = await db
    .select({ id: customers.id, name: customers.name })
    .from(customers)
    .where(eq(customers.organizationId, northwind));

  /* ---------------- Sales across the last 8 months ---------------- */
  const methods = ["card", "cash", "bank_transfer", "wallet"] as const;
  let saleCounter = 1041;
  const salesToInsert: Array<typeof sales.$inferInsert> = [];
  const saleItemDrafts: Array<{ reference: string; items: Array<typeof saleItems.$inferInsert> }> = [];

  for (let monthOffset = 7; monthOffset >= 0; monthOffset--) {
    const base = 12 - monthOffset;
    const volume = between(8 + base, 14 + base * 2);
    for (let i = 0; i < volume; i++) {
      const day = between(1, 28);
      const soldAt = new Date();
      soldAt.setUTCDate(1);
      soldAt.setUTCMonth(soldAt.getUTCMonth() - monthOffset);
      soldAt.setUTCDate(day);
      soldAt.setUTCHours(between(8, 19), between(0, 59), 0, 0);
      if (soldAt.getTime() > Date.now()) soldAt.setTime(Date.now() - between(1, 48) * 3600000);

      const customer = pick(northwindCustomers);
      const lineCount = between(1, 4);
      const items: Array<typeof saleItems.$inferInsert> = [];
      let subtotal = 0;
      let cost = 0;
      const used = new Set<number>();
      for (let l = 0; l < lineCount; l++) {
        const product = pick(northwindProducts);
        if (used.has(product.id)) continue;
        used.add(product.id);
        const qty = between(1, 6);
        const lineTotal = qty * product.priceCents;
        subtotal += lineTotal;
        cost += qty * product.costCents;
        items.push({
          saleId: 0,
          productId: product.id,
          productName: product.name,
          quantity: qty,
          unitPriceCents: product.priceCents,
          unitCostCents: product.costCents,
          lineTotalCents: lineTotal,
        });
      }
      if (items.length === 0) continue;

      const discount = rand() < 0.25 ? Math.round(subtotal * (rand() * 0.08 + 0.02)) : 0;
      const tax = Math.round((subtotal - discount) * 0.08);
      const status = monthOffset === 0 && rand() < 0.18 ? "pending" : rand() < 0.03 ? "refunded" : "paid";
      const reference = `INV-${saleCounter++}`;
      salesToInsert.push({
        organizationId: northwind,
        reference,
        customerId: customer.id,
        status,
        paymentMethod: pick(methods),
        subtotalCents: subtotal,
        discountCents: discount,
        taxCents: tax,
        totalCents: subtotal - discount + tax,
        costCents: cost,
        notes: rand() < 0.15 ? "Delivered by courier." : null,
        ...(status === "pending" && rand() < 0.7
          ? { channel: "online", deliveryAddress: pick(["KN 3 Rd, Kiyovu, Kigali", "KG 11 Ave, Kacyiru", "Nyarutarama, Kigali", "Remera, KG 17 Ave"]) }
          : {}),
        soldBy: pick([manager.id, ae.id, inv.id]),
        soldAt,
        createdAt: soldAt,
      });
      saleItemDrafts.push({ reference, items });
    }
  }

  for (let i = 0; i < salesToInsert.length; i += 200) {
    await db.insert(sales).values(salesToInsert.slice(i, i + 200));
  }
  const insertedSales = await db
    .select({ id: sales.id, reference: sales.reference })
    .from(sales)
    .where(eq(sales.organizationId, northwind));
  const saleIdByRef = new Map(insertedSales.map((s) => [s.reference, s.id]));
  const allSaleItems = saleItemDrafts.flatMap((draft) => {
    const saleId = saleIdByRef.get(draft.reference);
    return saleId ? draft.items.map((item) => ({ ...item, saleId })) : [];
  });
  for (let i = 0; i < allSaleItems.length; i += 400) {
    await db.insert(saleItems).values(allSaleItems.slice(i, i + 400));
  }

  /* ---------------- Purchases ---------------- */
  let purchaseCounter = 501;
  const purchaseRows: Array<typeof purchases.$inferInsert> = [];
  const purchaseDrafts: Array<{ reference: string; items: Array<typeof purchaseItems.$inferInsert> }> = [];
  for (let i = 0; i < 16; i++) {
    const purchasedAt = days(between(1, 230));
    const lineCount = between(1, 4);
    const items: Array<typeof purchaseItems.$inferInsert> = [];
    let subtotal = 0;
    const used = new Set<number>();
    for (let l = 0; l < lineCount; l++) {
      const product = pick(northwindProducts);
      if (used.has(product.id)) continue;
      used.add(product.id);
      const qty = between(10, 80);
      const lineTotal = qty * product.costCents;
      subtotal += lineTotal;
      items.push({ purchaseId: 0, productId: product.id, productName: product.name, quantity: qty, unitCostCents: product.costCents, lineTotalCents: lineTotal });
    }
    if (!items.length) continue;
    const tax = Math.round(subtotal * 0.08);
    const reference = `PO-${purchaseCounter++}`;
    purchaseRows.push({
      organizationId: northwind,
      reference,
      supplierName: pick(SUPPLIERS),
      status: pick(["received", "received", "received", "ordered", "cancelled"]),
      subtotalCents: subtotal,
      taxCents: tax,
      totalCents: subtotal + tax,
      notes: rand() < 0.3 ? "Bulk reorder for the quarter." : null,
      createdBy: pick([inv.id, manager.id]),
      purchasedAt,
      createdAt: purchasedAt,
    });
    purchaseDrafts.push({ reference, items });
  }
  await db.insert(purchases).values(purchaseRows);
  const insertedPurchases = await db
    .select({ id: purchases.id, reference: purchases.reference })
    .from(purchases)
    .where(eq(purchases.organizationId, northwind));
  const purchaseIdByRef = new Map(insertedPurchases.map((p) => [p.reference, p.id]));
  const allPurchaseItems = purchaseDrafts.flatMap((draft) => {
    const purchaseId = purchaseIdByRef.get(draft.reference);
    return purchaseId ? draft.items.map((item) => ({ ...item, purchaseId })) : [];
  });
  for (let i = 0; i < allPurchaseItems.length; i += 400) {
    await db.insert(purchaseItems).values(allPurchaseItems.slice(i, i + 400));
  }

  /* ---------------- Stock adjustments ---------------- */
  const adjTypes = ["damage", "recount", "theft", "return", "restock"] as const;
  const adjustmentRows: Array<typeof stockAdjustments.$inferInsert> = [];
  let adjCounter = 900;
  for (let i = 0; i < 14; i++) {
    const product = pick(northwindProducts);
    const type = pick(adjTypes);
    const negative = type === "damage" || type === "theft" || type === "recount";
    const qty = negative ? -between(1, 6) : between(2, 24);
    adjustmentRows.push({
      organizationId: northwind,
      reference: `ADJ-${adjCounter++}`,
      productId: product.id,
      type,
      quantity: qty,
      balanceAfter: between(3, 200),
      reason: {
        damage: "Damaged in transit — written off.",
        recount: "Cycle count variance corrected.",
        theft: "Shrinkage identified during audit.",
        return: "Customer return, restocked.",
        restock: "Manual top-up from overflow storage.",
      }[type],
      createdBy: pick([inv.id, manager.id]),
      createdAt: days(between(1, 120)),
    });
  }
  await db.insert(stockAdjustments).values(adjustmentRows);

  /* ---------------- Platform owner payouts ---------------- */
  await db.insert(payoutAccounts).values([
    { ownerUserId: owner.id, type: "mtn_momo", label: "MTN MoMo — main wallet", momoPhone: "250785193454", momoAccountName: owner.name, currency: "USD", isDefault: true },
    { ownerUserId: owner.id, type: "bank", label: "Bank of Kigali — Business", bankName: "Bank of Kigali", bankAccount: "••••4821", currency: "USD", isDefault: false },
  ]);

  const seededPayments = await db.select().from(payments);
  for (const payment of seededPayments) {
    const amount = `$${(payment.amountCents / 100).toFixed(2)}`;
    const via = payment.method === "mtn_momo" ? "MTN Mobile Money" : "card";
    await db.insert(payouts).values({
      organizationId: payment.organizationId,
      paymentId: payment.id,
      ownerUserId: owner.id,
      amountCents: payment.amountCents,
      currency: "USD",
      method: "mtn_momo",
      destinationLabel: "MTN MoMo — main wallet",
      destinationDetail: "250785193454",
      status: "pending",
      provider: "internal",
      ownerNotifiedAt: new Date(payment.createdAt.getTime() + 60_000),
      createdAt: payment.createdAt,
    });
    await db.insert(emailOutbox).values({
      organizationId: payment.organizationId,
      toEmail: owner.email,
      toName: owner.name,
      subject: `${amount} received — ${payment.plan === "pro" ? "Pro" : "Business"} plan`,
      template: "payout_notification",
      html: `<p>Northwind Traders paid ${amount} for the ${payment.plan} plan via ${via}.</p>`,
      text: `Payment received: ${amount} from Northwind Traders for the ${payment.plan} plan via ${via}. Reference ${payment.reference}.`,
      status: "captured",
      createdAt: new Date(payment.createdAt.getTime() + 60_000),
    });
  }

  /* ---------------- Activity ---------------- */
  const hoursAgo = (n: number) => new Date(Date.now() - n * 3600000);
  await db.insert(activityLog).values([
    { organizationId: northwind, userId: manager.id, actorName: manager.name, action: "created", entity: "customer", detail: "Added Isabela Ferreira (VIP distributor)", createdAt: hoursAgo(2) },
    { organizationId: northwind, userId: ae.id, actorName: ae.name, action: "created", entity: "sale", detail: "Recorded sale INV-1098 for $1,284.00", createdAt: hoursAgo(5) },
    { organizationId: northwind, userId: inv.id, actorName: inv.name, action: "adjusted", entity: "stock", detail: "Wrote off 3 damaged Pulse Wireless Earbuds", createdAt: hoursAgo(26) },
    { organizationId: northwind, userId: manager.id, actorName: manager.name, action: "updated", entity: "product", detail: 'Raised price on Vista 27" 4K Monitor', createdAt: hoursAgo(120) },
    { organizationId: kigali, userId: inv.id, actorName: inv.name, action: "created", entity: "organisation", detail: "Created Kigali Electronics", createdAt: hoursAgo(72) },
  ]);

  await seedFleetCompany(passwordHash, rand);
  await markPaidSalesPaid();

  console.log(`[seed] demo data created: ${salesToInsert.length} sales across 3 organisations`);
  return { seeded: true, users: 5, sales: salesToInsert.length };
}

/* ------------------------------------------------------------------ */
/* Demo: Iteka Logistics — car & truck hire                            */
/* ------------------------------------------------------------------ */

/** Demo sales marked "paid" were paid in full: record that, so lists and downloads show no balance due. */
async function markPaidSalesPaid() {
  const unpaid = await db
    .select({ id: sales.id, organizationId: sales.organizationId, totalCents: sales.totalCents, paymentMethod: sales.paymentMethod, soldAt: sales.soldAt })
    .from(sales)
    .where(and(eq(sales.status, "paid"), eq(sales.paidCents, 0)));
  await db
    .update(sales)
    .set({ paidCents: sql`${sales.totalCents}` })
    .where(and(eq(sales.status, "paid"), eq(sales.paidCents, 0)));
  // …and the money as received on the day of the sale, so day and month reports add up.
  const rows = unpaid.map((s) => ({
    organizationId: s.organizationId,
    sourceType: "sale",
    sourceId: s.id,
    amountCents: s.totalCents,
    method: (s.paymentMethod || "cash").slice(0, 30),
    note: "Paid at sale",
    createdAt: s.soldAt,
  }));
  for (let i = 0; i < rows.length; i += 200) await db.insert(orderPayments).values(rows.slice(i, i + 200));
}

async function seedFleetCompany(passwordHash: string, rand: () => number) {
  const between = (min: number, max: number) => Math.floor(rand() * (max - min + 1)) + min;
  const moses = await insertReturning(users, {
    name: "Moses Niyonzima",
    email: "moses@saledeck.io",
    passwordHash,
    emailVerifiedAt: new Date(),
    role: "user",
    jobTitle: "Fleet Manager",
    phone: "+250788000004",
    accent: "amber",
  });
  const org = await insertReturning(organizations, {
    name: "Iteka Logistics",
    slug: "iteka-logistics",
    plan: "business",
    status: "active",
    currency: "RWF",
    ownerUserId: moses.id,
  });
  await db.insert(memberships).values({ organizationId: org.id, userId: moses.id, role: "owner" });
  await db.insert(settings).values({
    organizationId: org.id,
    companyName: "Iteka Logistics",
    currency: "RWF",
    taxRate: 1800,
    lowStockThreshold: 2,
    phone: DEMO_CONTACT.phone,
    email: DEMO_CONTACT.email,
    address: "KK 15 Rd, Kicukiro, Kigali",
    shopEnabled: false,
    rentalsEnabled: true,
    shopTagline: "Cars, vans and trucks for hire — with or without a driver, anywhere in Rwanda.",
  });
  await db.insert(subscriptions).values({
    organizationId: org.id,
    userId: moses.id,
    plan: "business",
    status: "active",
    billingCycle: "monthly",
    seats: 25,
    grantedByOwner: false,
    currentPeriodEnd: new Date(Date.now() + 25 * 86400000),
  });

  // Rates in RWF (stored as cents, i.e. ×100).
  const rwf = (n: number) => n * 100;
  const fleet: Array<Omit<typeof vehicles.$inferInsert, "organizationId">> = [
    { name: "Toyota Corolla", type: "car", plate: "RAD 214 C", make: "Toyota", model: "Corolla", year: 2021, seats: 5, transmission: "Automatic", fuel: "Petrol", color: "White", dailyRateCents: rwf(45000), driverDailyCents: rwf(20000), depositCents: rwf(100000) },
    { name: "Toyota RAV4", type: "suv", plate: "RAE 908 B", make: "Toyota", model: "RAV4", year: 2022, seats: 5, transmission: "Automatic", fuel: "Hybrid", color: "Silver", dailyRateCents: rwf(70000), driverDailyCents: rwf(20000), depositCents: rwf(150000) },
    { name: "Land Cruiser Prado", type: "suv", plate: "RAF 120 A", make: "Toyota", model: "Prado TX", year: 2020, seats: 7, transmission: "Automatic", fuel: "Diesel", color: "Black", dailyRateCents: rwf(120000), driverDailyCents: rwf(25000), depositCents: rwf(250000) },
    { name: "Toyota Hilux Double Cab", type: "pickup", plate: "RAC 455 D", make: "Toyota", model: "Hilux", year: 2021, seats: 5, capacityKg: 1000, transmission: "Manual", fuel: "Diesel", color: "Grey", dailyRateCents: rwf(85000), driverDailyCents: rwf(20000), depositCents: rwf(200000) },
    { name: "Toyota Hiace Van", type: "van", plate: "RAB 771 F", make: "Toyota", model: "Hiace", year: 2019, seats: 14, transmission: "Manual", fuel: "Diesel", color: "White", dailyRateCents: rwf(90000), driverDailyCents: rwf(25000), depositCents: rwf(200000) },
    { name: "Toyota Coaster Bus", type: "bus", plate: "RAD 003 G", make: "Toyota", model: "Coaster", year: 2018, seats: 29, transmission: "Manual", fuel: "Diesel", color: "White", dailyRateCents: rwf(180000), driverDailyCents: rwf(30000), depositCents: rwf(300000) },
    { name: "Isuzu FRR 5-tonne Truck", type: "truck", plate: "RAE 362 T", make: "Isuzu", model: "FRR", year: 2020, capacityKg: 5000, transmission: "Manual", fuel: "Diesel", color: "Blue", dailyRateCents: rwf(150000), driverDailyCents: rwf(30000), depositCents: rwf(300000) },
    { name: "Fuso Fighter 10-tonne Truck", type: "truck", plate: "RAF 841 T", make: "Mitsubishi", model: "Fuso Fighter", year: 2019, capacityKg: 10000, transmission: "Manual", fuel: "Diesel", color: "White", dailyRateCents: rwf(230000), driverDailyCents: rwf(35000), depositCents: rwf(400000) },
    { name: "Honda XR 150 Motorbike", type: "motorcycle", plate: "RF 552 M", make: "Honda", model: "XR150", year: 2022, seats: 2, transmission: "Manual", fuel: "Petrol", color: "Red", dailyRateCents: rwf(15000), driverDailyCents: 0, depositCents: rwf(50000) },
    { name: "Toyota Fortuner", type: "suv", plate: "RAC 019 S", make: "Toyota", model: "Fortuner", year: 2021, seats: 7, transmission: "Automatic", fuel: "Diesel", color: "Bronze", dailyRateCents: rwf(95000), driverDailyCents: rwf(25000), depositCents: rwf(200000), status: "maintenance", notes: "Brake service — back on Friday." },
  ];
  await db.insert(vehicles).values(fleet.map((v) => ({ ...v, organizationId: org.id })));
  const rows = await db.select().from(vehicles).where(eq(vehicles.organizationId, org.id));

  const clients = [
    ["Kigali Convention Centre", "+250 788 310 100"],
    ["Rwanda Coffee Exporters", "+250 788 410 220"],
    ["Akagera Safaris", "+250 788 120 330"],
    ["Eric Mugisha", "+250 788 555 441"],
    ["Claudine Uwimana", "+250 788 555 552"],
    ["BuildRight Construction", "+250 788 610 663"],
    ["Visit Musanze Tours", "+250 788 720 774"],
    ["Patrick Nshimiyimana", "+250 788 555 885"],
  ] as const;
  const places = ["Kigali Airport (KGL)", "Kigali Heights", "Kicukiro office", "Musanze", "Huye", "Rubavu", "Nyamata"];
  const day = 86400000;
  const startOfToday = new Date();
  startOfToday.setUTCHours(6, 0, 0, 0);

  const drafts: Array<typeof bookings.$inferInsert> = [];
  let n = 2201;
  for (const vehicle of rows) {
    if (vehicle.status !== "available") continue;
    // Walk from ~70 days ago to ~20 days ahead, leaving gaps between hires.
    let cursor = startOfToday.getTime() - between(55, 70) * day;
    while (cursor < startOfToday.getTime() + 20 * day) {
      cursor += between(1, 6) * day;
      const length = between(1, vehicle.type === "truck" ? 4 : 6);
      const start = new Date(cursor + between(0, 4) * 3600000);
      const end = new Date(start.getTime() + length * day);
      cursor = end.getTime();
      const now = Date.now();
      const status =
        end.getTime() < now ? (rand() < 0.08 ? "cancelled" : "completed") : start.getTime() <= now ? "active" : rand() < 0.2 ? "request" : "confirmed";
      const withDriver = vehicle.type === "truck" || vehicle.type === "bus" ? true : rand() < 0.35;
      const days = Math.max(1, Math.ceil((end.getTime() - start.getTime()) / day));
      const driverCents = withDriver ? days * vehicle.driverDailyCents : 0;
      const total = days * vehicle.dailyRateCents + driverCents;
      const [client, phone] = clients[between(0, clients.length - 1)];
      const paymentStatus = status === "completed" ? "paid" : status === "active" ? "deposit" : status === "confirmed" && rand() < 0.5 ? "deposit" : "unpaid";
      drafts.push({
        organizationId: org.id,
        reference: `BK-${n++}`,
        vehicleId: vehicle.id,
        customerName: client,
        customerPhone: phone,
        startAt: start,
        endAt: end,
        pickupLocation: places[between(0, places.length - 1)],
        dropoffLocation: places[between(0, places.length - 1)],
        withDriver,
        driverName: withDriver ? ["Jean Bosco", "Emmanuel K.", "Alphonse R.", "Innocent M."][between(0, 3)] : null,
        status,
        paymentStatus,
        days,
        dailyRateCents: vehicle.dailyRateCents,
        driverCents,
        discountCents: 0,
        totalCents: total,
        depositCents: vehicle.depositCents,
        paidCents: paymentStatus === "paid" ? total : paymentStatus === "deposit" ? vehicle.depositCents : 0,
        channel: status === "request" ? "online" : "pos",
        createdBy: status === "request" ? null : moses.id,
        createdAt: new Date(start.getTime() - between(1, 10) * day),
      });
    }
  }
  for (let i = 0; i < drafts.length; i += 200) await db.insert(bookings).values(drafts.slice(i, i + 200));
  await db.insert(activityLog).values({
    organizationId: org.id,
    userId: moses.id,
    actorName: moses.name,
    action: "created",
    entity: "organisation",
    detail: "Created Iteka Logistics",
  });
}

/* ------------------------------------------------------------------ */
/* 2.7 showcase: products per company, roles, branding, deals          */
/* ------------------------------------------------------------------ */

const ALL_PRODUCTS = "sales,logistics,shop";

/**
 * Brings demo companies up to date — on a fresh seed and on databases seeded
 * by older versions. Every step checks first, so it is safe on every boot, and
 * it only ever touches the three demo companies.
 */
async function upgradeDemoShowcase() {
  const orgs = await db
    .select({ id: organizations.id, slug: organizations.slug, products: organizations.products })
    .from(organizations)
    .where(inArray(organizations.slug, DEMO_ORG_SLUGS));
  const bySlug = new Map(orgs.map((o) => [o.slug, o]));
  const northwind = bySlug.get("northwind");
  const kigali = bySlug.get("kigali-electronics");
  const iteka = bySlug.get("iteka-logistics");
  const passwordHash = hashPassword(DEMO_PASSWORD);

  // Each company runs only what it chose: a shop, a sales deck, a hire business.
  const wanted: Array<[typeof northwind, string]> = [
    [northwind, "sales,shop"],
    [kigali, "sales"],
    [iteka, "logistics"],
  ];
  for (const [org, products] of wanted) {
    if (org && org.products === ALL_PRODUCTS) await db.update(organizations).set({ products }).where(eq(organizations.id, org.id));
  }

  async function demoMember(orgId: number, values: { name: string; email: string; jobTitle: string; phone: string; accent: string }, role: string) {
    let [user] = await db.select({ id: users.id }).from(users).where(eq(users.email, values.email)).limit(1);
    if (!user) user = await insertReturning(users, { ...values, role: "user", passwordHash, emailVerifiedAt: new Date() });
    const [member] = await db
      .select({ id: memberships.id })
      .from(memberships)
      .where(and(eq(memberships.organizationId, orgId), eq(memberships.userId, user.id)))
      .limit(1);
    if (!member) await db.insert(memberships).values({ organizationId: orgId, userId: user.id, role });
  }

  async function demoShopper(orgId: number) {
    const email = "amani@example.com";
    const [found] = await db
      .select({ id: shopCustomers.id })
      .from(shopCustomers)
      .where(and(eq(shopCustomers.organizationId, orgId), eq(shopCustomers.email, email)))
      .limit(1);
    if (found) return null;
    const customer = await insertReturning(customers, {
      organizationId: orgId,
      name: "Amani Keza",
      email,
      phone: "+250 788 555 900",
      address: "KG 9 Ave, Nyarutarama, Kigali",
      tier: "regular",
      notes: "Created a website account.",
    });
    return insertReturning(shopCustomers, {
      organizationId: orgId,
      name: "Amani Keza",
      email,
      phone: "+250 788 555 900",
      address: "KG 9 Ave, Nyarutarama, Kigali",
      passwordHash,
      customerId: customer.id,
    });
  }

  if (northwind) {
    await demoMember(northwind.id, { name: "Nadia Uwera", email: "nadia@saledeck.io", jobTitle: "E-commerce Manager", phone: "+250788000005", accent: "rose" }, "shop_manager");
    const [hasCode] = await db.select({ id: discountCodes.id }).from(discountCodes).where(eq(discountCodes.organizationId, northwind.id)).limit(1);
    if (!hasCode) {
      await db.insert(discountCodes).values([
        { organizationId: northwind.id, code: "WELCOME10", kind: "percent", value: 10, appliesTo: "shop", minOrderCents: 0, maxUses: 500 },
        { organizationId: northwind.id, code: "BULK50", kind: "fixed", value: 5000, appliesTo: "shop", minOrderCents: 50000 },
      ]);
      // A few items on sale for the next two weeks.
      const catalogue = await db
        .select({ id: products.id, priceCents: products.priceCents })
        .from(products)
        .where(and(eq(products.organizationId, northwind.id), isNull(products.salePriceCents)))
        .orderBy(products.id)
        .limit(12);
      const endsAt = new Date(Date.now() + 14 * 86400000);
      for (const [i, p] of catalogue.entries()) {
        if (i % 4 !== 1) continue;
        const off = [15, 20, 25][i % 3];
        await db.update(products).set({ salePriceCents: Math.round((p.priceCents * (100 - off)) / 100), saleEndsAt: endsAt }).where(eq(products.id, p.id));
      }
      await db
        .update(settings)
        .set({
          brandColor: "#0f766e",
          shopHeadline: "Pro gear for work and play",
          shopAbout:
            "Northwind Traders has supplied offices, studios and events across Kigali since 2014. Every item ships with a local warranty, and our team sets up larger orders for you on site.",
        })
        .where(eq(settings.organizationId, northwind.id));
    }
    const shopper = await demoShopper(northwind.id);
    if (shopper) {
      // Give the demo customer some order history on this shop only.
      const recent = await db
        .select({ id: sales.id })
        .from(sales)
        .where(and(eq(sales.organizationId, northwind.id), eq(sales.channel, "online"), isNull(sales.shopCustomerId)))
        .orderBy(desc(sales.soldAt))
        .limit(3);
      if (recent.length) await db.update(sales).set({ shopCustomerId: shopper.id }).where(inArray(sales.id, recent.map((r) => r.id)));
    }
  }

  if (iteka) {
    await demoMember(iteka.id, { name: "Eric Habimana", email: "eric@saledeck.io", jobTitle: "Dispatcher", phone: "+250788000006", accent: "sky" }, "dispatcher");
    const [hasCode] = await db.select({ id: discountCodes.id }).from(discountCodes).where(eq(discountCodes.organizationId, iteka.id)).limit(1);
    if (!hasCode) {
      await db.insert(discountCodes).values([
        { organizationId: iteka.id, code: "WEEKLY15", kind: "percent", value: 15, appliesTo: "hire", minOrderCents: 30000000 },
        { organizationId: iteka.id, code: "SAFARI20", kind: "percent", value: 20, appliesTo: "hire", minOrderCents: 0, maxUses: 25 },
      ]);
      const [rav4] = await db.select({ id: vehicles.id, rate: vehicles.dailyRateCents }).from(vehicles).where(and(eq(vehicles.organizationId, iteka.id), eq(vehicles.name, "Toyota RAV4"))).limit(1);
      if (rav4) await db.update(vehicles).set({ saleDailyRateCents: Math.round(rav4.rate * 0.85), saleEndsAt: new Date(Date.now() + 21 * 86400000) }).where(eq(vehicles.id, rav4.id));
      await db
        .update(settings)
        .set({
          brandColor: "#ea580c",
          shopHeadline: "Hire cars, vans & trucks across Rwanda",
          shopAbout: "Iteka Logistics keeps a modern, fully insured fleet in Kigali. Book online, and we deliver the vehicle to you — with a professional driver if you like.",
        })
        .where(eq(settings.organizationId, iteka.id));
    }
    const shopper = await demoShopper(iteka.id);
    if (shopper) {
      const recent = await db
        .select({ id: bookings.id })
        .from(bookings)
        .where(and(eq(bookings.organizationId, iteka.id), isNull(bookings.shopCustomerId), inArray(bookings.status, ["request", "confirmed", "completed"])))
        .orderBy(desc(bookings.startAt))
        .limit(3);
      if (recent.length) await db.update(bookings).set({ shopCustomerId: shopper.id }).where(inArray(bookings.id, recent.map((r) => r.id)));
    }
  }
}

/* ------------------------------------------------------------------ */
/* 2.8 showcase: confirmed email, a service to confirm, an invoice      */
/* ------------------------------------------------------------------ */

/** The demo companies' contact details: the real Itekadeck line. */
const DEMO_CONTACT = { phone: "0785193454", email: "itekadeck@gmail.com" };
const OLD_DEMO_PHONES = ["+250 788 000 001", "+250 788 000 004", "+250788000004", "+250788000001"];
const OLD_DEMO_EMAILS = ["sales@northwind.example", "bookings@iteka-logistics.example"];

/** 2.9: databases seeded earlier still show made-up demo contacts — switch them, once, to the real ones. */
async function upgradeDemoContacts() {
  const demoOrgs = await db
    .select({ id: organizations.id })
    .from(organizations)
    .where(inArray(organizations.slug, ["northwind", "kigali-electronics", "iteka-logistics"]));
  if (!demoOrgs.length) return;
  const ids = demoOrgs.map((o) => o.id);
  await db
    .update(settings)
    .set({ phone: DEMO_CONTACT.phone })
    .where(and(inArray(settings.organizationId, ids), or(isNull(settings.phone), inArray(settings.phone, OLD_DEMO_PHONES))));
  await db
    .update(settings)
    .set({ email: DEMO_CONTACT.email })
    .where(and(inArray(settings.organizationId, ids), or(isNull(settings.email), inArray(settings.email, OLD_DEMO_EMAILS))));
}

async function upgradeDemoInvoices() {
  const { issueInvoice } = await import("@/lib/invoicing");
  for (const slug of ["northwind", "iteka-logistics"] as const) {
    const [org] = await db.select({ id: organizations.id }).from(organizations).where(eq(organizations.slug, slug)).limit(1);
    if (!org) continue;
    const [already] = await db.select({ id: invoices.id }).from(invoices).where(eq(invoices.organizationId, org.id)).limit(1);
    if (already) continue;
    const [amani] = await db
      .select({ id: shopCustomers.id })
      .from(shopCustomers)
      .where(and(eq(shopCustomers.organizationId, org.id), eq(shopCustomers.email, "amani@example.com")))
      .limit(1);
    if (!amani) continue;
    await db.update(shopCustomers).set({ emailVerifiedAt: new Date() }).where(eq(shopCustomers.id, amani.id));
    if (slug === "northwind") {
      const mine = await db.select({ id: sales.id }).from(sales).where(and(eq(sales.organizationId, org.id), eq(sales.shopCustomerId, amani.id))).orderBy(desc(sales.soldAt)).limit(3);
      // Oldest: delivered and invoiced. Middle: delivered, waiting for Amani to confirm. Newest: still being prepared.
      if (mine[2]) {
        await db.update(sales).set({ status: "paid" }).where(eq(sales.id, mine[2].id));
        await issueInvoice(org.id, { type: "sale", id: mine[2].id }, { kind: "customer", shopCustomerId: amani.id });
      }
      if (mine[1]) await db.update(sales).set({ status: "paid" }).where(eq(sales.id, mine[1].id));
      if (mine[0]) await db.update(sales).set({ status: "pending" }).where(eq(sales.id, mine[0].id));
      await markPaidSalesPaid();
    } else {
      const mine = await db.select({ id: bookings.id, status: bookings.status }).from(bookings).where(and(eq(bookings.organizationId, org.id), eq(bookings.shopCustomerId, amani.id))).limit(5);
      const done = mine.find((b) => b.status === "completed");
      if (!done) {
        const [past] = await db
          .select({ id: bookings.id })
          .from(bookings)
          .where(and(eq(bookings.organizationId, org.id), eq(bookings.status, "completed"), isNull(bookings.shopCustomerId)))
          .orderBy(desc(bookings.endAt))
          .limit(1);
        if (past) await db.update(bookings).set({ shopCustomerId: amani.id }).where(eq(bookings.id, past.id));
      }
    }
  }
}

/* ------------------------------------------------------------------ */
/* Demo databases created by older versions                            */
/* ------------------------------------------------------------------ */

/**
 * The demo seed only runs on an empty platform, so a demo database created
 * before 2.6 never got Iteka Logistics (Moses, and from 2.7 Eric). Add it — but
 * only where Northwind's demo owner exists, i.e. this is clearly a demo
 * database, and only if nothing already uses that address or those emails.
 */
async function addMissingDemoCompanies() {
  const [demoOwner] = await db.select({ id: users.id }).from(users).where(eq(users.email, DEMO_ACCOUNTS[1].email)).limit(1);
  if (!demoOwner) return;
  const [iteka] = await db.select({ id: organizations.id }).from(organizations).where(eq(organizations.slug, "iteka-logistics")).limit(1);
  const [moses] = await db.select({ id: users.id }).from(users).where(eq(users.email, "moses@saledeck.io")).limit(1);
  if (iteka || moses) return;
  await seedFleetCompany(hashPassword(DEMO_PASSWORD), mulberry32(20260301));
  console.log("[seed] added the Iteka Logistics demo company (moses@saledeck.io)");
}

/** Demo logins that really exist in this database — the sign-in page offers only these. */
export async function availableDemoAccounts() {
  const emails = DEMO_ACCOUNTS.map((a) => a.email);
  const rows = await db.select({ email: users.email }).from(users).where(inArray(users.email, emails));
  const present = new Set(rows.map((r) => r.email.toLowerCase()));
  return DEMO_ACCOUNTS.filter((a) => present.has(a.email));
}
