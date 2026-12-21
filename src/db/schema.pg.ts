import {
  boolean,
  index,
  integer,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
  varchar,
} from "drizzle-orm/pg-core";

/**
 * PostgreSQL schema. `schema.mysql.ts` mirrors it 1:1 — keep them in sync and
 * run `npm run db:ddl` after editing either file.
 *
 * Tenancy rule: every business table carries a NOT NULL `organization_id` with
 * NO default, so a write that forgets the tenant fails loudly instead of
 * silently landing in somebody else's organisation.
 */

const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();

/* ------------------------------------------------------------------ */
/* Identity                                                            */
/* ------------------------------------------------------------------ */

export const users = pgTable("users", {
  id: serial("id").primaryKey(),
  /** Null until the address has been verified via the emailed token. */
  emailVerifiedAt: timestamp("email_verified_at", { withTimezone: true }),
  name: varchar("name", { length: 160 }).notNull(),
  email: varchar("email", { length: 200 }).notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  /**
   * PLATFORM role. `owner` = Itekadeck platform owner (super admin).
   * Everyone else is `user`; their power inside a company comes from
   * `memberships.role`, never from this column.
   */
  role: varchar("role", { length: 20 }).notNull().default("user"),
  jobTitle: varchar("job_title", { length: 120 }),
  phone: varchar("phone", { length: 40 }),
  accent: varchar("accent", { length: 20 }).notNull().default("indigo"),
  isBlocked: boolean("is_blocked").notNull().default(false),
  /** Two-factor (TOTP) secret, encrypted with AUTH_SECRET. Set during setup, active once enabled. */
  totpSecret: text("totp_secret"),
  totpEnabledAt: timestamp("totp_enabled_at", { withTimezone: true }),
  /** Last accepted TOTP time-step, so a code can't be replayed. */
  totpLastStep: integer("totp_last_step"),
  /** JSON array of SHA-256 hashes of unused recovery codes. */
  recoveryCodes: text("recovery_codes"),
  passwordChangedAt: timestamp("password_changed_at", { withTimezone: true }),
  createdAt: createdAt(),
});

/** `token` holds the SHA-256 of the cookie value — the raw session id is never stored. */
export const sessions = pgTable(
  "sessions",
  {
    token: varchar("token", { length: 80 }).primaryKey(),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    ip: varchar("ip", { length: 64 }),
    userAgent: varchar("user_agent", { length: 255 }),
    /** Last request on this session — drives the idle timeout. */
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (table) => [index("sessions_user_idx").on(table.userId)],
);

/**
 * Fixed-window counters for rate limiting and account lockout. Kept in the
 * database so limits survive restarts and are shared by every server instance.
 */
export const rateLimits = pgTable(
  "rate_limits",
  {
    key: varchar("key", { length: 191 }).primaryKey(),
    hits: integer("hits").notNull().default(0),
    resetAt: timestamp("reset_at", { withTimezone: true }).notNull(),
  },
  (table) => [index("rate_limits_reset_idx").on(table.resetAt)],
);

/** Every sign-in attempt, for the security log and new-device alerts. */
export const loginEvents = pgTable(
  "login_events",
  {
    id: serial("id").primaryKey(),
    userId: integer("user_id").references(() => users.id, { onDelete: "cascade" }),
    email: varchar("email", { length: 200 }).notNull(),
    // success | bad_password | unknown_email | unverified | blocked | mfa_required | mfa_failed | rate_limited
    outcome: varchar("outcome", { length: 30 }).notNull(),
    // password | totp | recovery_code | reset_link | invite_link
    method: varchar("method", { length: 20 }).notNull().default("password"),
    ip: varchar("ip", { length: 64 }),
    userAgent: varchar("user_agent", { length: 255 }),
    createdAt: createdAt(),
  },
  (table) => [
    index("login_events_user_idx").on(table.userId, table.createdAt),
    index("login_events_created_idx").on(table.createdAt),
  ],
);

/**
 * Single-use emailed tokens.
 * purpose: verify (confirm address) | reset (forgot password) | invite (join a team)
 *          | mfa (password accepted, waiting for the 2FA code — 10 minutes)
 */
export const emailVerificationTokens = pgTable(
  "email_verification_tokens",
  {
    id: serial("id").primaryKey(),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    token: varchar("token", { length: 80 }).notNull().unique(),
    purpose: varchar("purpose", { length: 20 }).notNull().default("verify"),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    usedAt: timestamp("used_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (table) => [index("evt_user_idx").on(table.userId)],
);

/* ------------------------------------------------------------------ */
/* Tenancy                                                             */
/* ------------------------------------------------------------------ */

/** A tenant — one company with its own isolated data. */
export const organizations = pgTable(
  "organizations",
  {
    id: serial("id").primaryKey(),
    name: varchar("name", { length: 160 }).notNull(),
    slug: varchar("slug", { length: 80 }).notNull().unique(),
    plan: varchar("plan", { length: 20 }).notNull().default("free"),
    // active | suspended
    status: varchar("status", { length: 20 }).notNull().default("active"),
    currency: varchar("currency", { length: 8 }).notNull().default("USD"),
    /**
     * Which Itekadeck products this company uses, comma-separated:
     * sales (invoices, stock), logistics (fleet & bookings), shop (online store).
     * Chosen at sign-up; changeable in Settings.
     */
    products: varchar("products", { length: 60 }).notNull().default("sales,logistics,shop"),
    /** The member who created / pays for this organisation. */
    ownerUserId: integer("owner_user_id"),
    /** Discount on the Itekadeck plan, set by the platform owner (0–90 %). */
    discountPercent: integer("discount_percent").notNull().default(0),
    /** When the discount stops; null = until removed. */
    discountEndsAt: timestamp("discount_ends_at", { withTimezone: true }),
    discountNote: varchar("discount_note", { length: 160 }),
    createdAt: createdAt(),
  },
  (table) => [index("organizations_owner_idx").on(table.ownerUserId)],
);

/**
 * Platform-wide settings, edited by the platform owner: the support contact
 * shown everywhere, and plan prices (null = the default price in plans.ts).
 * Always a single row with id 1.
 */
export const platformSettings = pgTable("platform_settings", {
  id: integer("id").primaryKey(),
  supportPhone: varchar("support_phone", { length: 40 }).notNull().default("0785193454"),
  supportEmail: varchar("support_email", { length: 200 }).notNull().default("itekadeck@gmail.com"),
  proMonthlyCents: integer("pro_monthly_cents"),
  proYearlyCents: integer("pro_yearly_cents"),
  businessMonthlyCents: integer("business_monthly_cents"),
  businessYearlyCents: integer("business_yearly_cents"),
  /** Pay-by-USSD for plans: the owner's MoMo Pay merchant code and/or MoMo number. */
  momoPayCode: varchar("momo_pay_code", { length: 20 }),
  momoPhone: varchar("momo_phone", { length: 20 }),
  momoName: varchar("momo_name", { length: 80 }),
  /** RWF per 1 USD used to turn plan prices into the amount to send. */
  momoUsdRate: integer("momo_usd_rate"),
  /** Dial templates; {code}/{phone} and {amount} are filled in. */
  momoPayUssd: varchar("momo_pay_ussd", { length: 60 }),
  momoPhoneUssd: varchar("momo_phone_ussd", { length: 60 }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Which user belongs to which organisation, and with what role (owner | admin | staff). */
export const memberships = pgTable(
  "memberships",
  {
    id: serial("id").primaryKey(),
    organizationId: integer("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    role: varchar("role", { length: 20 }).notNull().default("staff"),
    createdAt: createdAt(),
  },
  (table) => [
    index("memberships_org_idx").on(table.organizationId),
    index("memberships_user_idx").on(table.userId),
    uniqueIndex("memberships_org_user_uq").on(table.organizationId, table.userId),
  ],
);

const orgId = () =>
  integer("organization_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" });

/* ------------------------------------------------------------------ */
/* Billing                                                             */
/* ------------------------------------------------------------------ */

export const subscriptions = pgTable(
  "subscriptions",
  {
    id: serial("id").primaryKey(),
    organizationId: orgId(),
    /** Who started / last changed the subscription. */
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    plan: varchar("plan", { length: 20 }).notNull().default("free"), // free | pro | business
    status: varchar("status", { length: 20 }).notNull().default("active"), // active | canceled | past_due
    billingCycle: varchar("billing_cycle", { length: 20 }).notNull().default("monthly"),
    seats: integer("seats").notNull().default(1),
    /** true when the platform owner granted the plan manually (no payment captured) */
    grantedByOwner: boolean("granted_by_owner").notNull().default(false),
    currentPeriodEnd: timestamp("current_period_end", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("subscriptions_org_idx").on(table.organizationId)],
);

export const payments = pgTable(
  "payments",
  {
    id: serial("id").primaryKey(),
    organizationId: orgId(),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    plan: varchar("plan", { length: 20 }).notNull(),
    billingCycle: varchar("billing_cycle", { length: 20 }).notNull().default("monthly"),
    amountCents: integer("amount_cents").notNull(),
    status: varchar("status", { length: 20 }).notNull().default("succeeded"),
    method: varchar("method", { length: 40 }).notNull().default("card"),
    cardLast4: varchar("card_last4", { length: 4 }),
    reference: varchar("reference", { length: 40 }).notNull(),
    // card | mtn_momo
    provider: varchar("provider", { length: 20 }).notNull().default("card"),
    payerPhone: varchar("payer_phone", { length: 24 }),
    /** Provider id: Stripe PaymentIntent or MoMo X-Reference-Id. */
    providerReference: varchar("provider_reference", { length: 100 }),
    /** Pay by USSD: what the payer sent (e.g. "25,000 RWF") and the owner's review. */
    localAmount: varchar("local_amount", { length: 40 }),
    reviewNote: varchar("review_note", { length: 240 }),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (table) => [index("payments_org_idx").on(table.organizationId)],
);

/* ------------------------------------------------------------------ */
/* Core business data (all tenant-scoped)                              */
/* ------------------------------------------------------------------ */

export const customers = pgTable(
  "customers",
  {
    id: serial("id").primaryKey(),
    organizationId: orgId(),
    name: varchar("name", { length: 160 }).notNull(),
    email: varchar("email", { length: 200 }),
    phone: varchar("phone", { length: 40 }),
    /** Rwanda TIN (9 digits), printed on the customer's tax receipts. */
    tin: varchar("tin", { length: 20 }),
    company: varchar("company", { length: 160 }),
    address: text("address"),
    // lead | regular | vip
    tier: varchar("tier", { length: 20 }).notNull().default("regular"),
    /** Most this customer may owe on credit (ideni). Null = no limit; 0 = no credit. */
    creditLimitCents: integer("credit_limit_cents"),
    notes: text("notes"),
    createdBy: integer("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (table) => [
    index("customers_name_idx").on(table.name),
    index("customers_org_idx").on(table.organizationId),
  ],
);

export const products = pgTable(
  "products",
  {
    id: serial("id").primaryKey(),
    organizationId: orgId(),
    sku: varchar("sku", { length: 40 }).notNull(),
    /** Barcode printed on the product (EAN-13, UPC, Code 128…), scanned at the till. Unique per company. */
    barcode: varchar("barcode", { length: 64 }),
    name: varchar("name", { length: 180 }).notNull(),
    category: varchar("category", { length: 80 }).notNull().default("General"),
    description: text("description"),
    unit: varchar("unit", { length: 20 }).notNull().default("pcs"),
    costCents: integer("cost_cents").notNull().default(0),
    priceCents: integer("price_cents").notNull().default(0),
    stockQty: integer("stock_qty").notNull().default(0),
    reorderLevel: integer("reorder_level").notNull().default(5),
    // active | archived
    status: varchar("status", { length: 20 }).notNull().default("active"),
    /** Listed in the organisation's public online shop. */
    shopPublished: boolean("shop_published").notNull().default(false),
    /** Online sale price (shown with the regular price struck through). */
    salePriceCents: integer("sale_price_cents"),
    saleEndsAt: timestamp("sale_ends_at", { withTimezone: true }),
    /** Set by the offline app: the same product sent twice (after a lost reply) is created once. */
    clientRef: varchar("client_ref", { length: 64 }),
    /**
     * RRA EBM tax band: A = exempt (0%), B = standard VAT (the company tax rate, 18% in Rwanda),
     * C = zero-rated / export (0%), D = not subject to VAT (0%).
     */
    taxType: varchar("tax_type", { length: 1 }).notNull().default("B"),
    createdAt: createdAt(),
  },
  (table) => [
    index("products_category_idx").on(table.category),
    uniqueIndex("products_org_client_ref_uq").on(table.organizationId, table.clientRef),
    // SKUs are unique per organisation, not platform-wide.
    uniqueIndex("products_org_sku_uq").on(table.organizationId, table.sku),
    uniqueIndex("products_org_barcode_uq").on(table.organizationId, table.barcode),
  ],
);

export const sales = pgTable(
  "sales",
  {
    id: serial("id").primaryKey(),
    organizationId: orgId(),
    reference: varchar("reference", { length: 40 }).notNull(),
    customerId: integer("customer_id").references(() => customers.id, { onDelete: "set null" }),
    // paid | pending | refunded
    status: varchar("status", { length: 20 }).notNull().default("paid"),
    paymentMethod: varchar("payment_method", { length: 30 }).notNull().default("cash"),
    subtotalCents: integer("subtotal_cents").notNull().default(0),
    discountCents: integer("discount_cents").notNull().default(0),
    taxCents: integer("tax_cents").notNull().default(0),
    totalCents: integer("total_cents").notNull().default(0),
    costCents: integer("cost_cents").notNull().default(0),
    notes: text("notes"),
    /** pos (recorded by staff) | online (placed in the public shop) */
    channel: varchar("channel", { length: 20 }).notNull().default("pos"),
    deliveryAddress: text("delivery_address"),
    /** Website customer account that placed an online order. */
    shopCustomerId: integer("shop_customer_id"),
    discountCode: varchar("discount_code", { length: 40 }),
    /** Money received so far. The order is "paid" once this reaches the total. */
    paidCents: integer("paid_cents").notNull().default(0),
    /** Last "balance still due" reminder sent to the customer. */
    balanceReminderAt: timestamp("balance_reminder_at", { withTimezone: true }),
    soldBy: integer("sold_by").references(() => users.id, { onDelete: "set null" }),
    soldAt: timestamp("sold_at", { withTimezone: true }).notNull().defaultNow(),
    /** Set by the offline app: a sale synced twice (after a lost reply) is recorded once. */
    clientRef: varchar("client_ref", { length: 64 }),
    /** Paid in a foreign currency: which one, how much of it (cents), and the rate used (1 unit = rate × company currency). */
    fxCurrency: varchar("fx_currency", { length: 8 }),
    fxAmountCents: integer("fx_amount_cents"),
    fxRate: varchar("fx_rate", { length: 24 }),
    /** Buyer's TIN for this sale's tax receipt (typed at the till or checkout; else the customer's). */
    buyerTin: varchar("buyer_tin", { length: 20 }),
    /** When the sale was refunded: the refund counts in that day's Z report. */
    refundedAt: timestamp("refunded_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (table) => [
    index("sales_sold_at_idx").on(table.soldAt),
    uniqueIndex("sales_org_client_ref_uq").on(table.organizationId, table.clientRef),
    index("sales_org_sold_idx").on(table.organizationId, table.soldAt),
    uniqueIndex("sales_org_reference_uq").on(table.organizationId, table.reference),
  ],
);

export const saleItems = pgTable(
  "sale_items",
  {
    id: serial("id").primaryKey(),
    saleId: integer("sale_id")
      .notNull()
      .references(() => sales.id, { onDelete: "cascade" }),
    productId: integer("product_id").references(() => products.id, { onDelete: "set null" }),
    productName: varchar("product_name", { length: 180 }).notNull(),
    quantity: integer("quantity").notNull().default(1),
    unitPriceCents: integer("unit_price_cents").notNull().default(0),
    unitCostCents: integer("unit_cost_cents").notNull().default(0),
    lineTotalCents: integer("line_total_cents").notNull().default(0),
  },
  (table) => [index("sale_items_sale_idx").on(table.saleId)],
);

export const purchases = pgTable(
  "purchases",
  {
    id: serial("id").primaryKey(),
    organizationId: orgId(),
    reference: varchar("reference", { length: 40 }).notNull(),
    supplierName: varchar("supplier_name", { length: 160 }).notNull(),
    // received | ordered | cancelled
    status: varchar("status", { length: 20 }).notNull().default("received"),
    subtotalCents: integer("subtotal_cents").notNull().default(0),
    taxCents: integer("tax_cents").notNull().default(0),
    totalCents: integer("total_cents").notNull().default(0),
    notes: text("notes"),
    createdBy: integer("created_by").references(() => users.id, { onDelete: "set null" }),
    purchasedAt: timestamp("purchased_at", { withTimezone: true }).notNull().defaultNow(),
    createdAt: createdAt(),
  },
  (table) => [
    index("purchases_date_idx").on(table.purchasedAt),
    uniqueIndex("purchases_org_reference_uq").on(table.organizationId, table.reference),
  ],
);

export const purchaseItems = pgTable(
  "purchase_items",
  {
    id: serial("id").primaryKey(),
    purchaseId: integer("purchase_id")
      .notNull()
      .references(() => purchases.id, { onDelete: "cascade" }),
    productId: integer("product_id").references(() => products.id, { onDelete: "set null" }),
    productName: varchar("product_name", { length: 180 }).notNull(),
    quantity: integer("quantity").notNull().default(1),
    unitCostCents: integer("unit_cost_cents").notNull().default(0),
    lineTotalCents: integer("line_total_cents").notNull().default(0),
  },
  (table) => [index("purchase_items_purchase_idx").on(table.purchaseId)],
);

export const stockAdjustments = pgTable(
  "stock_adjustments",
  {
    id: serial("id").primaryKey(),
    organizationId: orgId(),
    reference: varchar("reference", { length: 40 }).notNull(),
    productId: integer("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    // restock | damage | theft | recount | return
    type: varchar("type", { length: 20 }).notNull().default("restock"),
    quantity: integer("quantity").notNull().default(0), // signed delta
    balanceAfter: integer("balance_after").notNull().default(0),
    reason: text("reason"),
    createdBy: integer("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (table) => [
    index("stock_adjustments_product_idx").on(table.productId),
    index("stock_adjustments_org_idx").on(table.organizationId),
  ],
);

export const activityLog = pgTable(
  "activity_log",
  {
    id: serial("id").primaryKey(),
    organizationId: orgId(),
    userId: integer("user_id").references(() => users.id, { onDelete: "set null" }),
    actorName: varchar("actor_name", { length: 160 }),
    action: varchar("action", { length: 40 }).notNull(),
    entity: varchar("entity", { length: 40 }).notNull(),
    detail: text("detail"),
    createdAt: createdAt(),
  },
  (table) => [index("activity_log_org_idx").on(table.organizationId, table.createdAt)],
);

export const settings = pgTable(
  "settings",
  {
    id: serial("id").primaryKey(),
    organizationId: orgId(),
    companyName: varchar("company_name", { length: 160 }).notNull(),
    currency: varchar("currency", { length: 8 }).notNull().default("USD"),
    taxRate: integer("tax_rate").notNull().default(800), // basis points (800 = 8%)
    lowStockThreshold: integer("low_stock_threshold").notNull().default(10),
    // Printed on invoices and receipts
    address: text("address"),
    phone: varchar("phone", { length: 40 }),
    email: varchar("email", { length: 200 }),
    /** Tax registration number (e.g. TIN / VAT number). */
    taxId: varchar("tax_id", { length: 60 }),
    /** Footer on invoices: payment instructions, thank-you note… */
    invoiceNote: text("invoice_note"),
    /** Public storefront at /shop/<org slug>. */
    shopEnabled: boolean("shop_enabled").notNull().default(false),
    /** Vehicles can be requested for hire from the storefront. */
    rentalsEnabled: boolean("rentals_enabled").notNull().default(false),
    shopTagline: varchar("shop_tagline", { length: 200 }),
    /** Branding for the company's website: colour, logo, headline, about text. */
    brandColor: varchar("brand_color", { length: 9 }),
    logoMediaId: integer("logo_media_id"),
    shopHeadline: varchar("shop_headline", { length: 120 }),
    shopAbout: text("shop_about"),
    /** Shown to customers who pay ahead: MoMo number, bank account, name to pay to… */
    shopPaymentInstructions: text("shop_payment_instructions"),
    /** The AI chat helper on the company's website (Pro/Business plans). */
    aiStorefrontHelper: boolean("ai_storefront_helper").notNull().default(true),
    /** RRA tax receipts (EBM): off | training (practice receipts, not sent to RRA) | live (signed by the company's VSDC). */
    ebmMode: varchar("ebm_mode", { length: 10 }).notNull().default("off"),
    /** Address of the company's RRA-certified VSDC (Virtual Sales Data Controller). */
    ebmVsdcUrl: varchar("ebm_vsdc_url", { length: 300 }),
    /** Branch id registered with RRA ("00" = head office). */
    ebmBranchId: varchar("ebm_branch_id", { length: 10 }).notNull().default("00"),
    /** Device number issued with the VSDC certificate. */
    ebmDeviceNo: varchar("ebm_device_no", { length: 60 }),
    /** WhatsApp number customers order on (international format, e.g. +250788123456). */
    whatsappNumber: varchar("whatsapp_number", { length: 30 }),
    /** Show "Order on WhatsApp" on the company's website. */
    whatsappOrdering: boolean("whatsapp_ordering").notNull().default(false),
    /** Currencies shown on the website next to prices, comma-separated (e.g. "USD,EUR"). */
    shopCurrencies: varchar("shop_currencies", { length: 80 }),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex("settings_org_uq").on(table.organizationId)],
);

/* ------------------------------------------------------------------ */
/* Fleet & bookings (cars, trucks, vans… for hire)                     */
/* ------------------------------------------------------------------ */

export const vehicles = pgTable(
  "vehicles",
  {
    id: serial("id").primaryKey(),
    organizationId: orgId(),
    name: varchar("name", { length: 120 }).notNull(),
    // car | suv | van | pickup | truck | bus | motorcycle | equipment
    type: varchar("type", { length: 20 }).notNull().default("car"),
    plate: varchar("plate", { length: 30 }).notNull(),
    make: varchar("make", { length: 60 }),
    model: varchar("model", { length: 60 }),
    year: integer("year"),
    seats: integer("seats"),
    /** Payload for trucks/vans, in kilograms. */
    capacityKg: integer("capacity_kg"),
    transmission: varchar("transmission", { length: 20 }),
    fuel: varchar("fuel", { length: 20 }),
    color: varchar("color", { length: 30 }),
    dailyRateCents: integer("daily_rate_cents").notNull().default(0),
    /** Added per day when a driver is requested. */
    driverDailyCents: integer("driver_daily_cents").notNull().default(0),
    depositCents: integer("deposit_cents").notNull().default(0),
    /** Online promotional daily rate, optional end date. */
    saleDailyRateCents: integer("sale_daily_rate_cents"),
    saleEndsAt: timestamp("sale_ends_at", { withTimezone: true }),
    // available | maintenance | retired
    status: varchar("status", { length: 20 }).notNull().default("available"),
    /** Shown on the public rentals page when rentals are enabled. */
    shopPublished: boolean("shop_published").notNull().default(true),
    /** Shown to customers on the booking website. */
    description: text("description"),
    notes: text("notes"),
    createdAt: createdAt(),
  },
  (table) => [
    uniqueIndex("vehicles_org_plate_uq").on(table.organizationId, table.plate),
    index("vehicles_org_status_idx").on(table.organizationId, table.status),
  ],
);

export const bookings = pgTable(
  "bookings",
  {
    id: serial("id").primaryKey(),
    organizationId: orgId(),
    reference: varchar("reference", { length: 40 }).notNull(),
    vehicleId: integer("vehicle_id")
      .notNull()
      .references(() => vehicles.id, { onDelete: "cascade" }),
    customerId: integer("customer_id").references(() => customers.id, { onDelete: "set null" }),
    customerName: varchar("customer_name", { length: 160 }).notNull(),
    customerPhone: varchar("customer_phone", { length: 40 }),
    customerEmail: varchar("customer_email", { length: 200 }),
    startAt: timestamp("start_at", { withTimezone: true }).notNull(),
    endAt: timestamp("end_at", { withTimezone: true }).notNull(),
    pickupLocation: varchar("pickup_location", { length: 200 }),
    dropoffLocation: varchar("dropoff_location", { length: 200 }),
    withDriver: boolean("with_driver").notNull().default(false),
    driverName: varchar("driver_name", { length: 120 }),
    // request (from the shop) | confirmed | active (on hire) | completed | cancelled
    status: varchar("status", { length: 20 }).notNull().default("confirmed"),
    // unpaid | deposit | paid | refunded
    paymentStatus: varchar("payment_status", { length: 20 }).notNull().default("unpaid"),
    days: integer("days").notNull().default(1),
    dailyRateCents: integer("daily_rate_cents").notNull().default(0),
    driverCents: integer("driver_cents").notNull().default(0),
    discountCents: integer("discount_cents").notNull().default(0),
    totalCents: integer("total_cents").notNull().default(0),
    depositCents: integer("deposit_cents").notNull().default(0),
    paidCents: integer("paid_cents").notNull().default(0),
    /** pos (entered by staff) | online (requested in the shop) */
    channel: varchar("channel", { length: 20 }).notNull().default("pos"),
    shopCustomerId: integer("shop_customer_id"),
    discountCode: varchar("discount_code", { length: 40 }),
    notes: text("notes"),
    /** Deadline reminders already sent (so the daily job never repeats one). */
    pickupReminderAt: timestamp("pickup_reminder_at", { withTimezone: true }),
    returnReminderAt: timestamp("return_reminder_at", { withTimezone: true }),
    overdueAlertAt: timestamp("overdue_alert_at", { withTimezone: true }),
    /** Last "balance still due" reminder sent to the customer. */
    balanceReminderAt: timestamp("balance_reminder_at", { withTimezone: true }),
    createdBy: integer("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (table) => [
    uniqueIndex("bookings_org_reference_uq").on(table.organizationId, table.reference),
    index("bookings_vehicle_time_idx").on(table.vehicleId, table.startAt, table.endAt),
    index("bookings_org_start_idx").on(table.organizationId, table.startAt),
  ],
);

/* ------------------------------------------------------------------ */
/* Photos (stored in the database so every host works the same)        */
/* ------------------------------------------------------------------ */

export const media = pgTable(
  "media",
  {
    id: serial("id").primaryKey(),
    organizationId: orgId(),
    // product | vehicle | logo
    ownerType: varchar("owner_type", { length: 20 }).notNull(),
    ownerId: integer("owner_id").notNull().default(0),
    // image/jpeg | image/png | image/webp — checked against the file's bytes
    mime: varchar("mime", { length: 30 }).notNull(),
    bytes: integer("bytes").notNull(),
    width: integer("width"),
    height: integer("height"),
    sort: integer("sort").notNull().default(0),
    /** Base64 image data (longtext on MySQL). */
    data: text("data_b64").notNull(),
    createdAt: createdAt(),
  },
  (table) => [index("media_owner_idx").on(table.organizationId, table.ownerType, table.ownerId)],
);

/* ------------------------------------------------------------------ */
/* Online discounts                                                    */
/* ------------------------------------------------------------------ */

export const discountCodes = pgTable(
  "discount_codes",
  {
    id: serial("id").primaryKey(),
    organizationId: orgId(),
    code: varchar("code", { length: 40 }).notNull(),
    // percent | fixed
    kind: varchar("kind", { length: 10 }).notNull().default("percent"),
    /** Percent (1–90) or a fixed amount in cents. */
    value: integer("value").notNull(),
    // shop | hire | all
    appliesTo: varchar("applies_to", { length: 10 }).notNull().default("all"),
    minOrderCents: integer("min_order_cents").notNull().default(0),
    maxUses: integer("max_uses"),
    usedCount: integer("used_count").notNull().default(0),
    startsAt: timestamp("starts_at", { withTimezone: true }),
    endsAt: timestamp("ends_at", { withTimezone: true }),
    active: boolean("active").notNull().default(true),
    createdAt: createdAt(),
  },
  (table) => [uniqueIndex("discount_codes_org_code_uq").on(table.organizationId, table.code)],
);

/* ------------------------------------------------------------------ */
/* Website customer accounts (separate from staff — never reach the   */
/* dashboard; each company's customers are its own)                   */
/* ------------------------------------------------------------------ */

export const shopCustomers = pgTable(
  "shop_customers",
  {
    id: serial("id").primaryKey(),
    organizationId: orgId(),
    name: varchar("name", { length: 160 }).notNull(),
    email: varchar("email", { length: 200 }).notNull(),
    phone: varchar("phone", { length: 40 }),
    address: text("address"),
    passwordHash: text("password_hash").notNull(),
    /** Matching row in the company's customer list. */
    customerId: integer("customer_id"),
    /** Set when the customer clicks the link in the confirmation email. */
    emailVerifiedAt: timestamp("email_verified_at", { withTimezone: true }),
    lastLoginAt: timestamp("last_login_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (table) => [uniqueIndex("shop_customers_org_email_uq").on(table.organizationId, table.email)],
);

export const shopSessions = pgTable(
  "shop_sessions",
  {
    /** SHA-256 of the cookie value. */
    token: varchar("token", { length: 64 }).primaryKey(),
    shopCustomerId: integer("shop_customer_id")
      .notNull()
      .references(() => shopCustomers.id, { onDelete: "cascade" }),
    organizationId: orgId(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: createdAt(),
  },
  (table) => [index("shop_sessions_customer_idx").on(table.shopCustomerId)],
);

export const shopTokens = pgTable(
  "shop_tokens",
  {
    /** SHA-256 of the emailed token. */
    token: varchar("token", { length: 64 }).primaryKey(),
    shopCustomerId: integer("shop_customer_id")
      .notNull()
      .references(() => shopCustomers.id, { onDelete: "cascade" }),
    purpose: varchar("purpose", { length: 20 }).notNull().default("reset"),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    usedAt: timestamp("used_at", { withTimezone: true }),
  },
);

/**
 * In-app notifications. One row per recipient: a staff member (user_id) or a
 * website customer (shop_customer_id) — never both.
 */
export const notifications = pgTable(
  "notifications",
  {
    id: serial("id").primaryKey(),
    organizationId: orgId(),
    userId: integer("user_id").references(() => users.id, { onDelete: "cascade" }),
    shopCustomerId: integer("shop_customer_id").references(() => shopCustomers.id, { onDelete: "cascade" }),
    kind: varchar("kind", { length: 40 }).notNull(),
    title: varchar("title", { length: 200 }).notNull(),
    body: text("body"),
    link: varchar("link", { length: 300 }),
    readAt: timestamp("read_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (table) => [
    index("notifications_user_idx").on(table.userId, table.createdAt),
    index("notifications_shopper_idx").on(table.shopCustomerId, table.createdAt),
  ],
);

/**
 * Invoices issued when the customer confirms the service was delivered (or
 * staff issue one). Never edited after issue: a refund marks it declined.
 */
export const invoices = pgTable(
  "invoices",
  {
    id: serial("id").primaryKey(),
    organizationId: orgId(),
    number: varchar("number", { length: 40 }).notNull(),
    /** sale | booking */
    sourceType: varchar("source_type", { length: 10 }).notNull(),
    sourceId: integer("source_id").notNull(),
    reference: varchar("reference", { length: 40 }).notNull(),
    shopCustomerId: integer("shop_customer_id").references(() => shopCustomers.id, { onDelete: "set null" }),
    customerName: varchar("customer_name", { length: 160 }).notNull(),
    customerEmail: varchar("customer_email", { length: 200 }),
    /** JSON: [{ name, quantity, unitCents, totalCents }] */
    lines: text("line_items").notNull(),
    subtotalCents: integer("subtotal_cents").notNull().default(0),
    discountCents: integer("discount_cents").notNull().default(0),
    taxCents: integer("tax_cents").notNull().default(0),
    totalCents: integer("total_cents").notNull().default(0),
    /** issued | refund_requested | refunded (declined) */
    status: varchar("status", { length: 20 }).notNull().default("issued"),
    /** customer | staff */
    confirmedBy: varchar("confirmed_by", { length: 10 }).notNull().default("customer"),
    issuedAt: timestamp("issued_at", { withTimezone: true }).notNull().defaultNow(),
    refundReason: text("refund_reason"),
    refundRequestedAt: timestamp("refund_requested_at", { withTimezone: true }),
    refundedAt: timestamp("refunded_at", { withTimezone: true }),
    refundedCents: integer("refunded_cents").notNull().default(0),
    refundNote: text("refund_note"),
    refundedBy: integer("refunded_by").references(() => users.id, { onDelete: "set null" }),
  },
  (table) => [
    uniqueIndex("invoices_org_number_uq").on(table.organizationId, table.number),
    uniqueIndex("invoices_source_uq").on(table.organizationId, table.sourceType, table.sourceId),
    index("invoices_shopper_idx").on(table.shopCustomerId),
  ],
);

/* ------------------------------------------------------------------ */
/* Platform-level (Itekadeck owner) data                                */
/* ------------------------------------------------------------------ */

/**
 * Durable record of every transactional email. Doubles as the audit trail and,
 * when no SMTP credentials are configured, as the outbox shown to the platform owner.
 */
export const emailOutbox = pgTable(
  "email_outbox",
  {
    id: serial("id").primaryKey(),
    /** Organisation the email relates to, when there is one. */
    organizationId: integer("organization_id").references(() => organizations.id, { onDelete: "set null" }),
    toEmail: varchar("to_email", { length: 200 }).notNull(),
    toName: varchar("to_name", { length: 160 }),
    subject: varchar("subject", { length: 240 }).notNull(),
    template: varchar("template", { length: 60 }).notNull(),
    html: text("html").notNull(),
    text: text("text").notNull(),
    // sent = delivered by SMTP, captured = no SMTP configured, failed = error
    status: varchar("status", { length: 20 }).notNull().default("captured"),
    errorMessage: text("error_message"),
    providerMessageId: varchar("provider_message_id", { length: 200 }),
    createdAt: createdAt(),
  },
  (table) => [index("outbox_created_idx").on(table.createdAt)],
);

/** Where the platform owner's money goes: an MTN MoMo wallet or a bank account. */
export const payoutAccounts = pgTable(
  "payout_accounts",
  {
    id: serial("id").primaryKey(),
    organizationId: integer("organization_id").references(() => organizations.id, { onDelete: "set null" }),
    ownerUserId: integer("owner_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    // mtn_momo | bank
    type: varchar("type", { length: 20 }).notNull().default("mtn_momo"),
    label: varchar("label", { length: 120 }).notNull(),
    momoPhone: varchar("momo_phone", { length: 24 }),
    momoAccountName: varchar("momo_account_name", { length: 160 }),
    bankName: varchar("bank_name", { length: 160 }),
    bankAccount: varchar("bank_account", { length: 60 }),
    currency: varchar("currency", { length: 8 }).notNull().default("USD"),
    isDefault: boolean("is_default").notNull().default(false),
    createdAt: createdAt(),
  },
  (table) => [index("payout_accounts_owner_idx").on(table.ownerUserId)],
);

/** Money moving from a subscription payment to the platform owner's account. */
export const payouts = pgTable(
  "payouts",
  {
    id: serial("id").primaryKey(),
    /** The paying organisation. */
    organizationId: integer("organization_id").references(() => organizations.id, { onDelete: "set null" }),
    paymentId: integer("payment_id").references(() => payments.id, { onDelete: "set null" }),
    ownerUserId: integer("owner_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    amountCents: integer("amount_cents").notNull(),
    currency: varchar("currency", { length: 8 }).notNull().default("USD"),
    // mtn_momo | bank | internal
    method: varchar("method", { length: 20 }).notNull().default("mtn_momo"),
    destinationLabel: varchar("destination_label", { length: 120 }).notNull(),
    destinationDetail: varchar("destination_detail", { length: 200 }).notNull(),
    // pending | transferred | failed
    status: varchar("status", { length: 20 }).notNull().default("pending"),
    provider: varchar("provider", { length: 30 }).notNull().default("internal"),
    providerReference: varchar("provider_reference", { length: 100 }),
    failureReason: text("failure_reason"),
    ownerNotifiedAt: timestamp("owner_notified_at", { withTimezone: true }),
    transferredAt: timestamp("transferred_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (table) => [index("payouts_owner_idx").on(table.ownerUserId)],
);

export type Organization = typeof organizations.$inferSelect;
export type Membership = typeof memberships.$inferSelect;
export type User = typeof users.$inferSelect;
export type Customer = typeof customers.$inferSelect;
export type Product = typeof products.$inferSelect;
export type Sale = typeof sales.$inferSelect;
export type SaleItem = typeof saleItems.$inferSelect;
export type Purchase = typeof purchases.$inferSelect;
export type PurchaseItem = typeof purchaseItems.$inferSelect;
export type StockAdjustment = typeof stockAdjustments.$inferSelect;
export type Subscription = typeof subscriptions.$inferSelect;
export type Payment = typeof payments.$inferSelect;
export type EmailVerificationToken = typeof emailVerificationTokens.$inferSelect;
export type EmailOutboxRow = typeof emailOutbox.$inferSelect;
export type PayoutAccount = typeof payoutAccounts.$inferSelect;
export type Payout = typeof payouts.$inferSelect;
export type Settings = typeof settings.$inferSelect;
export type LoginEvent = typeof loginEvents.$inferSelect;

export type Vehicle = typeof vehicles.$inferSelect;
export type Booking = typeof bookings.$inferSelect;
export type Media = typeof media.$inferSelect;
export type DiscountCode = typeof discountCodes.$inferSelect;
export type Notification = typeof notifications.$inferSelect;
export type Invoice = typeof invoices.$inferSelect;
export type ShopCustomer = typeof shopCustomers.$inferSelect;

/* ------------------------------------------------------------------ */
/* Payments: every amount received, and customers' proofs of payment   */
/* ------------------------------------------------------------------ */

/** One row per amount received for an order (sale) or a hire (booking). */
export const orderPayments = pgTable(
  "order_payments",
  {
    id: serial("id").primaryKey(),
    organizationId: orgId(),
    // sale | booking
    sourceType: varchar("source_type", { length: 10 }).notNull(),
    sourceId: integer("source_id").notNull(),
    amountCents: integer("amount_cents").notNull(),
    // cash | mobile_money | bank | card | other
    method: varchar("method", { length: 30 }).notNull().default("cash"),
    /** Transaction ID from the MoMo message or bank slip. */
    reference: varchar("reference", { length: 80 }),
    /** The customer's proof this payment was approved from, if any. */
    proofId: integer("proof_id"),
    note: varchar("note", { length: 200 }),
    recordedBy: integer("recorded_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (table) => [index("order_payments_org_source_idx").on(table.organizationId, table.sourceType, table.sourceId)],
);

/**
 * A customer's "I've paid": a receipt photo and/or the pasted MoMo/bank
 * message. Staff approve it (which records the payment) or reject it.
 */
export const paymentProofs = pgTable(
  "payment_proofs",
  {
    id: serial("id").primaryKey(),
    organizationId: orgId(),
    sourceType: varchar("source_type", { length: 10 }).notNull(),
    sourceId: integer("source_id").notNull(),
    shopCustomerId: integer("shop_customer_id"),
    payerName: varchar("payer_name", { length: 160 }),
    amountCents: integer("amount_cents").notNull(),
    method: varchar("method", { length: 30 }).notNull().default("mobile_money"),
    reference: varchar("reference", { length: 80 }),
    message: text("message"),
    // pending | approved | rejected
    status: varchar("status", { length: 20 }).notNull().default("pending"),
    reviewNote: varchar("review_note", { length: 240 }),
    /** The AI reading of the receipt (JSON), kept so a second look costs nothing. */
    aiCheck: text("ai_check"),
    reviewedBy: integer("reviewed_by").references(() => users.id, { onDelete: "set null" }),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (table) => [
    index("payment_proofs_org_status_idx").on(table.organizationId, table.status),
    index("payment_proofs_source_idx").on(table.organizationId, table.sourceType, table.sourceId),
  ],
);

/* ------------------------------------------------------------------ */
/* AI features: one row per answer, for the monthly allowance and cost  */
/* ------------------------------------------------------------------ */

export const aiUsage = pgTable(
  "ai_usage",
  {
    id: serial("id").primaryKey(),
    organizationId: orgId(),
    // assistant | proof | writer | storefront
    feature: varchar("feature", { length: 20 }).notNull(),
    userId: integer("user_id").references(() => users.id, { onDelete: "set null" }),
    model: varchar("model", { length: 60 }).notNull(),
    inputTokens: integer("input_tokens").notNull().default(0),
    outputTokens: integer("output_tokens").notNull().default(0),
    createdAt: createdAt(),
  },
  (table) => [index("ai_usage_org_created_idx").on(table.organizationId, table.createdAt)],
);

/* ------------------------------------------------------------------ */
/* Tax receipts (RRA EBM) and exchange rates                           */
/* ------------------------------------------------------------------ */

/**
 * One tax receipt per sale (and one for its refund). Numbered per company.
 * In "training" mode it is a practice receipt; in "live" mode the VSDC signs it
 * and the signature, internal data and SDC details are stored here.
 */
export const taxReceipts = pgTable(
  "tax_receipts",
  {
    id: serial("id").primaryKey(),
    organizationId: orgId(),
    saleId: integer("sale_id").notNull(),
    /** NS normal sale · NR normal refund · TS training sale · TR training refund */
    receiptType: varchar("receipt_type", { length: 2 }).notNull(),
    /** Sequential per company. */
    number: integer("number").notNull(),
    /** pending | signed | failed | training */
    status: varchar("status", { length: 12 }).notNull().default("pending"),
    customerTin: varchar("customer_tin", { length: 20 }),
    customerName: varchar("customer_name", { length: 160 }),
    customerPhone: varchar("customer_phone", { length: 40 }),
    /** 0 for the first receipt of a sale; +1 each time buyer details are corrected (refund + new receipt). */
    revision: integer("revision").notNull().default(0),
    /** Refund: the number of the sale receipt it cancels. Corrected sale receipt: the number it replaces. */
    originalNumber: integer("original_number"),
    /** JSON: tax bands A–D with taxable amount and tax, and the lines as printed. */
    breakdown: text("breakdown").notNull(),
    totalCents: integer("total_cents").notNull(),
    taxCents: integer("tax_cents").notNull(),
    sdcId: varchar("sdc_id", { length: 40 }),
    sdcReceiptNo: varchar("sdc_receipt_no", { length: 40 }),
    sdcTotalReceiptNo: varchar("sdc_total_receipt_no", { length: 40 }),
    internalData: varchar("internal_data", { length: 120 }),
    signature: varchar("signature", { length: 120 }),
    mrc: varchar("mrc", { length: 60 }),
    sdcAt: timestamp("sdc_at", { withTimezone: true }),
    lastError: text("last_error"),
    attempts: integer("attempts").notNull().default(0),
    createdAt: createdAt(),
  },
  (table) => [
    uniqueIndex("tax_receipts_org_number_uq").on(table.organizationId, table.number),
    uniqueIndex("tax_receipts_org_sale_type_rev_uq").on(table.organizationId, table.saleId, table.receiptType, table.revision),
  ],
);

/** How much one unit of a foreign currency is worth in the company's currency. */
export const exchangeRates = pgTable(
  "exchange_rates",
  {
    id: serial("id").primaryKey(),
    organizationId: orgId(),
    currency: varchar("currency", { length: 8 }).notNull(),
    /** Decimal text, e.g. "1452.37": 1 USD = 1452.37 RWF. */
    rate: varchar("rate", { length: 24 }).notNull(),
    /** market (updated automatically) | manual (set by the company, never overwritten) */
    source: varchar("source", { length: 10 }).notNull().default("market"),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex("exchange_rates_org_currency_uq").on(table.organizationId, table.currency)],
);

/**
 * Z reports: each "Close day" freezes the money taken since the previous close.
 * Sales up to closedAt can't be edited or deleted afterwards (refunds still can,
 * and count on the day they happen).
 */
export const dayClosings = pgTable(
  "day_closings",
  {
    id: serial("id").primaryKey(),
    organizationId: orgId(),
    /** Z-0001, Z-0002 … per company, never reused. */
    number: integer("number").notNull(),
    /** Period covered: (openedAt, closedAt]. openedAt is the previous close, null for the first. */
    openedAt: timestamp("opened_at", { withTimezone: true }),
    closedAt: timestamp("closed_at", { withTimezone: true }).notNull(),
    /** Company-time date of the close, YYYY-MM-DD. */
    businessDay: varchar("business_day", { length: 10 }).notNull(),
    closedBy: integer("closed_by").references(() => users.id, { onDelete: "set null" }),
    closedByName: varchar("closed_by_name", { length: 120 }),
    openingFloatCents: integer("opening_float_cents").notNull().default(0),
    cashExpectedCents: integer("cash_expected_cents").notNull().default(0),
    cashCountedCents: integer("cash_counted_cents").notNull().default(0),
    differenceCents: integer("difference_cents").notNull().default(0),
    netSalesCents: integer("net_sales_cents").notNull().default(0),
    /** Full frozen report (JSON). */
    totals: text("totals").notNull(),
    note: varchar("note", { length: 400 }),
    createdAt: createdAt(),
  },
  (table) => [
    uniqueIndex("day_closings_org_number_uq").on(table.organizationId, table.number),
    index("day_closings_org_closed_idx").on(table.organizationId, table.closedAt),
  ],
);

/**
 * Money the company spends: rent, salaries, transport, fuel, electricity…
 * Dated when recorded. Cash expenses come out of the expected cash in the Z report.
 * Voided (never deleted) so the history stays; a day that's closed can't be changed.
 */
export const expenses = pgTable(
  "expenses",
  {
    id: serial("id").primaryKey(),
    organizationId: orgId(),
    category: varchar("category", { length: 30 }).notNull().default("other"),
    description: varchar("description", { length: 240 }).notNull(),
    paidTo: varchar("paid_to", { length: 160 }),
    amountCents: integer("amount_cents").notNull(),
    paymentMethod: varchar("payment_method", { length: 30 }).notNull().default("cash"),
    spentAt: timestamp("spent_at", { withTimezone: true }).notNull().defaultNow(),
    recordedBy: integer("recorded_by").references(() => users.id, { onDelete: "set null" }),
    recordedByName: varchar("recorded_by_name", { length: 120 }),
    voidedAt: timestamp("voided_at", { withTimezone: true }),
    voidedByName: varchar("voided_by_name", { length: 120 }),
    voidReason: varchar("void_reason", { length: 240 }),
    createdAt: createdAt(),
  },
  (table) => [index("expenses_org_spent_idx").on(table.organizationId, table.spentAt)],
);

export type Expense = typeof expenses.$inferSelect;
export type TaxReceipt = typeof taxReceipts.$inferSelect;
export type DayClosing = typeof dayClosings.$inferSelect;
export type ExchangeRate = typeof exchangeRates.$inferSelect;
