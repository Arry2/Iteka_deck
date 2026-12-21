import "server-only";
import { dbTlsOptions, isTransactionPooler } from "./tls";

import { sql } from "drizzle-orm";
import { db, isMySql, pool } from "./index";
import { rowsOf } from "./crud";
import { MYSQL_DDL, POSTGRES_DDL } from "./ddl";

/**
 * Runtime schema bootstrap + upgrades.
 *
 * Goal: `npm run build && npm start` is enough — no `drizzle-kit push`, no
 * manual DDL. On the first database access the app will:
 *
 *   1. create the database named in `DATABASE_URL` if it does not exist
 *   2. create every table, foreign key and index (idempotently)
 *   3. upgrade databases created by older releases (see UPGRADES below)
 *
 * The applied schema version is stored in `saledeck_meta`, so steps 2–3 only
 * run when the code is newer than the database. Everything is memoised per
 * process and guarded by a database lock so parallel workers cannot race.
 */

/** Bump whenever ddl.ts or UPGRADES changes. */
export const SCHEMA_VERSION = 19;

type BootstrapResult = {
  dialect: "mysql" | "postgres";
  databaseCreated: boolean;
  schemaVersion: number;
  statementsRun: number;
  skipped: number;
  warnings: number;
  durationMs: number;
};

const LOCK_KEY = "saledeck_bootstrap";

/** Error codes that simply mean "this already exists / is already gone". */
const IGNORABLE_MYSQL_CODES = new Set([
  1005, // can't create table (FK already exists on MariaDB)
  1050, // table already exists
  1060, // duplicate column name
  1061, // duplicate key name (index already exists)
  1091, // can't drop; check that column/key exists
  1826, // duplicate foreign key constraint name
]);
const IGNORABLE_PG_CODES = new Set([
  "42P07", // duplicate table / index
  "42710", // duplicate object (constraint)
  "42701", // duplicate column
  "42704", // undefined object (dropping something already gone)
]);

function errorCode(error: unknown): string | number | undefined {
  const err = error as { code?: string | number; errno?: number; cause?: { code?: string; errno?: number } };
  return err?.errno ?? err?.cause?.errno ?? err?.code ?? err?.cause?.code;
}

function isIgnorable(error: unknown): boolean {
  const code = errorCode(error);
  if (code === undefined) return false;
  if (typeof code === "number") return IGNORABLE_MYSQL_CODES.has(code);
  return IGNORABLE_PG_CODES.has(code) || IGNORABLE_MYSQL_CODES.has(Number(code));
}

function describe(error: unknown): string {
  const cause = (error as { cause?: unknown })?.cause;
  if (cause instanceof Error) return cause.message;
  if (error instanceof Error) return error.message;
  return String(error);
}

/* ------------------------------------------------------------------ */
/* Upgrades for databases created by earlier releases                  */
/* ------------------------------------------------------------------ */

/** Tenant tables whose organization_id used to silently default to 1. */
const TENANT_TABLES = [
  "activity_log",
  "day_closings",
  "expenses",
  "customers",
  "payments",
  "products",
  "purchases",
  "sales",
  "settings",
  "stock_adjustments",
  "subscriptions",
];
/** Platform tables where organization_id becomes optional. */
const PLATFORM_TABLES = ["email_outbox", "payout_accounts", "payouts"];

const PG_UPGRADES: string[] = [
  ...TENANT_TABLES.map((t) => `ALTER TABLE "${t}" ALTER COLUMN "organization_id" DROP DEFAULT`),
  ...PLATFORM_TABLES.flatMap((t) => [
    `ALTER TABLE "${t}" ALTER COLUMN "organization_id" DROP DEFAULT`,
    `ALTER TABLE "${t}" ALTER COLUMN "organization_id" DROP NOT NULL`,
  ]),
  `ALTER TABLE "users" ALTER COLUMN "role" SET DEFAULT 'user'`,
  `ALTER TABLE "settings" ALTER COLUMN "company_name" DROP DEFAULT`,
  `ALTER TABLE "organizations" ALTER COLUMN "currency" SET DEFAULT 'USD'`,
  `ALTER TABLE "email_verification_tokens" ADD COLUMN IF NOT EXISTS "purpose" varchar(20) DEFAULT 'verify' NOT NULL`,
  // SKUs and document references were unique platform-wide; now per organisation.
  `ALTER TABLE "products" DROP CONSTRAINT IF EXISTS "products_sku_unique"`,
  `ALTER TABLE "sales" DROP CONSTRAINT IF EXISTS "sales_reference_unique"`,
  `ALTER TABLE "purchases" DROP CONSTRAINT IF EXISTS "purchases_reference_unique"`,
  // v3 — two-factor auth, session metadata, hashed session ids
  `ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "totp_secret" text`,
  `ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "totp_enabled_at" timestamp with time zone`,
  `ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "totp_last_step" integer`,
  `ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "recovery_codes" text`,
  `ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "password_changed_at" timestamp with time zone`,
  `ALTER TABLE "sessions" ADD COLUMN IF NOT EXISTS "ip" varchar(64)`,
  `ALTER TABLE "sessions" ADD COLUMN IF NOT EXISTS "user_agent" varchar(255)`,
  // v4 — business details printed on invoices
  `ALTER TABLE "settings" ADD COLUMN IF NOT EXISTS "address" text`,
  `ALTER TABLE "settings" ADD COLUMN IF NOT EXISTS "phone" varchar(40)`,
  `ALTER TABLE "settings" ADD COLUMN IF NOT EXISTS "email" varchar(200)`,
  `ALTER TABLE "settings" ADD COLUMN IF NOT EXISTS "tax_id" varchar(60)`,
  `ALTER TABLE "settings" ADD COLUMN IF NOT EXISTS "invoice_note" text`,
  // v5 — session idle timeout (rate_limits is created by the main DDL)
  `ALTER TABLE "sessions" ADD COLUMN IF NOT EXISTS "last_seen_at" timestamp with time zone`,
  // v6 — online shop & fleet (vehicles/bookings tables come from the main DDL)
  `ALTER TABLE "products" ADD COLUMN IF NOT EXISTS "shop_published" boolean DEFAULT false NOT NULL`,
  `ALTER TABLE "sales" ADD COLUMN IF NOT EXISTS "channel" varchar(20) DEFAULT 'pos' NOT NULL`,
  `ALTER TABLE "sales" ADD COLUMN IF NOT EXISTS "delivery_address" text`,
  `ALTER TABLE "settings" ADD COLUMN IF NOT EXISTS "shop_enabled" boolean DEFAULT false NOT NULL`,
  `ALTER TABLE "settings" ADD COLUMN IF NOT EXISTS "rentals_enabled" boolean DEFAULT false NOT NULL`,
  `ALTER TABLE "settings" ADD COLUMN IF NOT EXISTS "shop_tagline" varchar(200)`,  // v7 — products per company, photos, discounts, website accounts, branding (new tables come from the main DDL)
  `ALTER TABLE "organizations" ADD COLUMN IF NOT EXISTS "products" varchar(60) DEFAULT 'sales,logistics,shop' NOT NULL`,
  `ALTER TABLE "products" ADD COLUMN IF NOT EXISTS "sale_price_cents" integer`,
  `ALTER TABLE "products" ADD COLUMN IF NOT EXISTS "sale_ends_at" timestamp with time zone`,
  `ALTER TABLE "vehicles" ADD COLUMN IF NOT EXISTS "sale_daily_rate_cents" integer`,
  `ALTER TABLE "vehicles" ADD COLUMN IF NOT EXISTS "sale_ends_at" timestamp with time zone`,
  `ALTER TABLE "sales" ADD COLUMN IF NOT EXISTS "shop_customer_id" integer`,
  `ALTER TABLE "sales" ADD COLUMN IF NOT EXISTS "discount_code" varchar(40)`,
  `ALTER TABLE "bookings" ADD COLUMN IF NOT EXISTS "shop_customer_id" integer`,
  `ALTER TABLE "bookings" ADD COLUMN IF NOT EXISTS "discount_code" varchar(40)`,
  `ALTER TABLE "settings" ADD COLUMN IF NOT EXISTS "brand_color" varchar(9)`,
  `ALTER TABLE "settings" ADD COLUMN IF NOT EXISTS "logo_media_id" integer`,
  `ALTER TABLE "settings" ADD COLUMN IF NOT EXISTS "shop_headline" varchar(120)`,
  `ALTER TABLE "settings" ADD COLUMN IF NOT EXISTS "shop_about" text`,
  // v8 — customer email confirmation, deadline reminders (notifications/invoices come from the main DDL)
  `ALTER TABLE "shop_customers" ADD COLUMN IF NOT EXISTS "email_verified_at" timestamp with time zone`,
  `ALTER TABLE "bookings" ADD COLUMN IF NOT EXISTS "pickup_reminder_at" timestamp with time zone`,
  `ALTER TABLE "bookings" ADD COLUMN IF NOT EXISTS "return_reminder_at" timestamp with time zone`,
  `ALTER TABLE "bookings" ADD COLUMN IF NOT EXISTS "overdue_alert_at" timestamp with time zone`,
  // v9 — plan discounts per company (platform_settings comes from the main DDL)
  `ALTER TABLE "organizations" ADD COLUMN IF NOT EXISTS "discount_percent" integer DEFAULT 0 NOT NULL`,
  `ALTER TABLE "organizations" ADD COLUMN IF NOT EXISTS "discount_ends_at" timestamp with time zone`,
  `ALTER TABLE "organizations" ADD COLUMN IF NOT EXISTS "discount_note" varchar(160)`,
  // v10 — part payments, balance reminders, payment instructions (payments / payment_proofs come from the main DDL)
  `ALTER TABLE "sales" ADD COLUMN IF NOT EXISTS "paid_cents" integer DEFAULT 0 NOT NULL`,
  `ALTER TABLE "sales" ADD COLUMN IF NOT EXISTS "balance_reminder_at" timestamp with time zone`,
  `ALTER TABLE "bookings" ADD COLUMN IF NOT EXISTS "balance_reminder_at" timestamp with time zone`,
  `ALTER TABLE "settings" ADD COLUMN IF NOT EXISTS "shop_payment_instructions" text`,
  // Orders already marked paid were paid in full.
  `UPDATE "sales" SET "paid_cents" = "total_cents" WHERE "status" = 'paid' AND "paid_cents" = 0`,
  // v11 — offline app: sales and products sent twice are saved once
  `ALTER TABLE "sales" ADD COLUMN IF NOT EXISTS "client_ref" varchar(64)`,
  `ALTER TABLE "products" ADD COLUMN IF NOT EXISTS "client_ref" varchar(64)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "sales_org_client_ref_uq" ON "sales" ("organization_id", "client_ref")`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "products_org_client_ref_uq" ON "products" ("organization_id", "client_ref")`,
  // Databases first created at v10 (demo data seeded after that step): paid sales are paid in full.
  `UPDATE "sales" SET "paid_cents" = "total_cents" WHERE "status" = 'paid' AND "paid_cents" = 0`,
  // v12 — new teal brand: websites still on the old default purple move to teal
  `UPDATE "settings" SET "brand_color" = '#0f766e' WHERE lower("brand_color") = '#4f46e5'`,
  // v13 — AI features (ai_usage comes from the main DDL)
  `ALTER TABLE "settings" ADD COLUMN IF NOT EXISTS "ai_storefront_helper" boolean DEFAULT true NOT NULL`,
  `ALTER TABLE "payment_proofs" ADD COLUMN IF NOT EXISTS "ai_check" text`,
  `ALTER TABLE "vehicles" ADD COLUMN IF NOT EXISTS "description" text`,
  // v14 — RRA tax receipts, WhatsApp ordering, foreign currencies (new tables come from the main DDL)
  `ALTER TABLE "products" ADD COLUMN IF NOT EXISTS "tax_type" varchar(1) DEFAULT 'B' NOT NULL`,
  `ALTER TABLE "sales" ADD COLUMN IF NOT EXISTS "fx_currency" varchar(8)`,
  `ALTER TABLE "sales" ADD COLUMN IF NOT EXISTS "fx_amount_cents" integer`,
  `ALTER TABLE "sales" ADD COLUMN IF NOT EXISTS "fx_rate" varchar(24)`,
  `ALTER TABLE "settings" ADD COLUMN IF NOT EXISTS "ebm_mode" varchar(10) DEFAULT 'off' NOT NULL`,
  `ALTER TABLE "settings" ADD COLUMN IF NOT EXISTS "ebm_vsdc_url" varchar(300)`,
  `ALTER TABLE "settings" ADD COLUMN IF NOT EXISTS "ebm_branch_id" varchar(10) DEFAULT '00' NOT NULL`,
  `ALTER TABLE "settings" ADD COLUMN IF NOT EXISTS "ebm_device_no" varchar(60)`,
  `ALTER TABLE "settings" ADD COLUMN IF NOT EXISTS "whatsapp_number" varchar(30)`,
  `ALTER TABLE "settings" ADD COLUMN IF NOT EXISTS "whatsapp_ordering" boolean DEFAULT false NOT NULL`,
  `ALTER TABLE "settings" ADD COLUMN IF NOT EXISTS "shop_currencies" varchar(80)`,
  // v15 — buyer TIN and phone on tax receipts, corrections
  `ALTER TABLE "customers" ADD COLUMN IF NOT EXISTS "tin" varchar(20)`,
  `ALTER TABLE "sales" ADD COLUMN IF NOT EXISTS "buyer_tin" varchar(20)`,
  `ALTER TABLE "tax_receipts" ADD COLUMN IF NOT EXISTS "customer_phone" varchar(40)`,
  `ALTER TABLE "tax_receipts" ADD COLUMN IF NOT EXISTS "revision" integer DEFAULT 0 NOT NULL`,
  `ALTER TABLE "tax_receipts" ADD COLUMN IF NOT EXISTS "original_number" integer`,
  `DROP INDEX IF EXISTS "tax_receipts_org_sale_type_uq"`,
  // v16 — day closing (Z reports), refund dates, pay plans by MoMo USSD
  `ALTER TABLE "sales" ADD COLUMN IF NOT EXISTS "refunded_at" timestamp with time zone`,
  `ALTER TABLE "payments" ADD COLUMN IF NOT EXISTS "local_amount" varchar(40)`,
  `ALTER TABLE "payments" ADD COLUMN IF NOT EXISTS "review_note" varchar(240)`,
  `ALTER TABLE "payments" ADD COLUMN IF NOT EXISTS "reviewed_at" timestamp with time zone`,
  `ALTER TABLE "platform_settings" ADD COLUMN IF NOT EXISTS "momo_pay_code" varchar(20)`,
  `ALTER TABLE "platform_settings" ADD COLUMN IF NOT EXISTS "momo_phone" varchar(20)`,
  `ALTER TABLE "platform_settings" ADD COLUMN IF NOT EXISTS "momo_name" varchar(80)`,
  `ALTER TABLE "platform_settings" ADD COLUMN IF NOT EXISTS "momo_usd_rate" integer`,
  `ALTER TABLE "platform_settings" ADD COLUMN IF NOT EXISTS "momo_pay_ussd" varchar(60)`,
  `ALTER TABLE "platform_settings" ADD COLUMN IF NOT EXISTS "momo_phone_ussd" varchar(60)`,
  // v18 — customer credit limits (ideni)
  `ALTER TABLE "customers" ADD COLUMN IF NOT EXISTS "credit_limit_cents" integer`,
  // v19 — product barcodes
  `ALTER TABLE "products" ADD COLUMN IF NOT EXISTS "barcode" varchar(64)`,
];

const MYSQL_UPGRADES: string[] = [
  ...TENANT_TABLES.map((t) => `ALTER TABLE \`${t}\` ALTER COLUMN \`organization_id\` DROP DEFAULT`),
  ...PLATFORM_TABLES.map((t) => `ALTER TABLE \`${t}\` MODIFY \`organization_id\` int NULL`),
  "ALTER TABLE `users` ALTER COLUMN `role` SET DEFAULT 'user'",
  "ALTER TABLE `settings` ALTER COLUMN `company_name` DROP DEFAULT",
  "ALTER TABLE `organizations` ALTER COLUMN `currency` SET DEFAULT 'USD'",
  "ALTER TABLE `email_verification_tokens` ADD COLUMN `purpose` varchar(20) NOT NULL DEFAULT 'verify'",
  "ALTER TABLE `products` DROP INDEX `products_sku_unique`",
  "ALTER TABLE `sales` DROP INDEX `sales_reference_unique`",
  "ALTER TABLE `purchases` DROP INDEX `purchases_reference_unique`",
  // On MySQL the generated DDL declares unique keys inside CREATE TABLE, which
  // is a no-op for existing tables — add them explicitly.
  "CREATE UNIQUE INDEX `products_org_sku_uq` ON `products` (`organization_id`, `sku`)",
  "CREATE UNIQUE INDEX `sales_org_reference_uq` ON `sales` (`organization_id`, `reference`)",
  "CREATE UNIQUE INDEX `purchases_org_reference_uq` ON `purchases` (`organization_id`, `reference`)",
  "CREATE UNIQUE INDEX `memberships_org_user_uq` ON `memberships` (`organization_id`, `user_id`)",
  "CREATE UNIQUE INDEX `settings_org_uq` ON `settings` (`organization_id`)",
  // v3 — two-factor auth, session metadata, hashed session ids
  "ALTER TABLE `users` ADD COLUMN `totp_secret` text",
  "ALTER TABLE `users` ADD COLUMN `totp_enabled_at` datetime(3)",
  "ALTER TABLE `users` ADD COLUMN `totp_last_step` int",
  "ALTER TABLE `users` ADD COLUMN `recovery_codes` text",
  "ALTER TABLE `users` ADD COLUMN `password_changed_at` datetime(3)",
  "ALTER TABLE `sessions` ADD COLUMN `ip` varchar(64)",
  "ALTER TABLE `sessions` ADD COLUMN `user_agent` varchar(255)",
  // v4 — business details printed on invoices
  "ALTER TABLE `settings` ADD COLUMN `address` text",
  "ALTER TABLE `settings` ADD COLUMN `phone` varchar(40)",
  "ALTER TABLE `settings` ADD COLUMN `email` varchar(200)",
  "ALTER TABLE `settings` ADD COLUMN `tax_id` varchar(60)",
  "ALTER TABLE `settings` ADD COLUMN `invoice_note` text",
  // v5 — session idle timeout (rate_limits is created by the main DDL)
  "ALTER TABLE `sessions` ADD COLUMN `last_seen_at` datetime(3)",
  // v6 — online shop & fleet (vehicles/bookings tables come from the main DDL)
  "ALTER TABLE `products` ADD COLUMN `shop_published` boolean DEFAULT false NOT NULL",
  "ALTER TABLE `sales` ADD COLUMN `channel` varchar(20) DEFAULT 'pos' NOT NULL",
  "ALTER TABLE `sales` ADD COLUMN `delivery_address` text",
  "ALTER TABLE `settings` ADD COLUMN `shop_enabled` boolean DEFAULT false NOT NULL",
  "ALTER TABLE `settings` ADD COLUMN `rentals_enabled` boolean DEFAULT false NOT NULL",
  "ALTER TABLE `settings` ADD COLUMN `shop_tagline` varchar(200)",  // v7 — products per company, photos, discounts, website accounts, branding (new tables come from the main DDL)
  "ALTER TABLE `organizations` ADD COLUMN `products` varchar(60) DEFAULT 'sales,logistics,shop' NOT NULL",
  "ALTER TABLE `products` ADD COLUMN `sale_price_cents` int",
  "ALTER TABLE `products` ADD COLUMN `sale_ends_at` datetime(3)",
  "ALTER TABLE `vehicles` ADD COLUMN `sale_daily_rate_cents` int",
  "ALTER TABLE `vehicles` ADD COLUMN `sale_ends_at` datetime(3)",
  "ALTER TABLE `sales` ADD COLUMN `shop_customer_id` int",
  "ALTER TABLE `sales` ADD COLUMN `discount_code` varchar(40)",
  "ALTER TABLE `bookings` ADD COLUMN `shop_customer_id` int",
  "ALTER TABLE `bookings` ADD COLUMN `discount_code` varchar(40)",
  "ALTER TABLE `settings` ADD COLUMN `brand_color` varchar(9)",
  "ALTER TABLE `settings` ADD COLUMN `logo_media_id` int",
  "ALTER TABLE `settings` ADD COLUMN `shop_headline` varchar(120)",
  "ALTER TABLE `settings` ADD COLUMN `shop_about` text",
  // v8 — customer email confirmation, deadline reminders
  "ALTER TABLE `shop_customers` ADD COLUMN `email_verified_at` datetime(3)",
  "ALTER TABLE `bookings` ADD COLUMN `pickup_reminder_at` datetime(3)",
  "ALTER TABLE `bookings` ADD COLUMN `return_reminder_at` datetime(3)",
  "ALTER TABLE `bookings` ADD COLUMN `overdue_alert_at` datetime(3)",
  // v9 — plan discounts per company
  "ALTER TABLE `organizations` ADD COLUMN `discount_percent` int NOT NULL DEFAULT 0",
  "ALTER TABLE `organizations` ADD COLUMN `discount_ends_at` datetime(3)",
  "ALTER TABLE `organizations` ADD COLUMN `discount_note` varchar(160)",
  // v10 — part payments, balance reminders, payment instructions
  "ALTER TABLE `sales` ADD COLUMN `paid_cents` int NOT NULL DEFAULT 0",
  "ALTER TABLE `sales` ADD COLUMN `balance_reminder_at` datetime(3)",
  "ALTER TABLE `bookings` ADD COLUMN `balance_reminder_at` datetime(3)",
  "ALTER TABLE `settings` ADD COLUMN `shop_payment_instructions` text",
  "UPDATE `sales` SET `paid_cents` = `total_cents` WHERE `status` = 'paid' AND `paid_cents` = 0",
  // v11 — offline app: sales and products sent twice are saved once
  "ALTER TABLE `sales` ADD COLUMN `client_ref` varchar(64)",
  "ALTER TABLE `products` ADD COLUMN `client_ref` varchar(64)",
  "CREATE UNIQUE INDEX `sales_org_client_ref_uq` ON `sales` (`organization_id`, `client_ref`)",
  "CREATE UNIQUE INDEX `products_org_client_ref_uq` ON `products` (`organization_id`, `client_ref`)",
  "UPDATE `sales` SET `paid_cents` = `total_cents` WHERE `status` = 'paid' AND `paid_cents` = 0",
  // v12 — new teal brand: websites still on the old default purple move to teal
  "UPDATE `settings` SET `brand_color` = '#0f766e' WHERE lower(`brand_color`) = '#4f46e5'",
  // v13 — AI features (ai_usage comes from the main DDL)
  "ALTER TABLE `settings` ADD COLUMN `ai_storefront_helper` boolean DEFAULT true NOT NULL",
  "ALTER TABLE `payment_proofs` ADD COLUMN `ai_check` text",
  "ALTER TABLE `vehicles` ADD COLUMN `description` text",
  // v14 — RRA tax receipts, WhatsApp ordering, foreign currencies (new tables come from the main DDL)
  "ALTER TABLE `products` ADD COLUMN `tax_type` varchar(1) NOT NULL DEFAULT 'B'",
  "ALTER TABLE `sales` ADD COLUMN `fx_currency` varchar(8)",
  "ALTER TABLE `sales` ADD COLUMN `fx_amount_cents` int",
  "ALTER TABLE `sales` ADD COLUMN `fx_rate` varchar(24)",
  "ALTER TABLE `settings` ADD COLUMN `ebm_mode` varchar(10) NOT NULL DEFAULT 'off'",
  "ALTER TABLE `settings` ADD COLUMN `ebm_vsdc_url` varchar(300)",
  "ALTER TABLE `settings` ADD COLUMN `ebm_branch_id` varchar(10) NOT NULL DEFAULT '00'",
  "ALTER TABLE `settings` ADD COLUMN `ebm_device_no` varchar(60)",
  "ALTER TABLE `settings` ADD COLUMN `whatsapp_number` varchar(30)",
  "ALTER TABLE `settings` ADD COLUMN `whatsapp_ordering` boolean NOT NULL DEFAULT false",
  "ALTER TABLE `settings` ADD COLUMN `shop_currencies` varchar(80)",
  // v15 — buyer TIN and phone on tax receipts, corrections
  "ALTER TABLE `customers` ADD COLUMN `tin` varchar(20)",
  "ALTER TABLE `sales` ADD COLUMN `buyer_tin` varchar(20)",
  "ALTER TABLE `tax_receipts` ADD COLUMN `customer_phone` varchar(40)",
  "ALTER TABLE `tax_receipts` ADD COLUMN `revision` int NOT NULL DEFAULT 0",
  "ALTER TABLE `tax_receipts` ADD COLUMN `original_number` int",
  "DROP INDEX `tax_receipts_org_sale_type_uq` ON `tax_receipts`",
  // v16 — day closing (Z reports), refund dates, pay plans by MoMo USSD
  "ALTER TABLE `sales` ADD COLUMN `refunded_at` timestamp NULL",
  "ALTER TABLE `payments` ADD COLUMN `local_amount` varchar(40)",
  "ALTER TABLE `payments` ADD COLUMN `review_note` varchar(240)",
  "ALTER TABLE `payments` ADD COLUMN `reviewed_at` timestamp NULL",
  "ALTER TABLE `platform_settings` ADD COLUMN `momo_pay_code` varchar(20)",
  "ALTER TABLE `platform_settings` ADD COLUMN `momo_phone` varchar(20)",
  "ALTER TABLE `platform_settings` ADD COLUMN `momo_name` varchar(80)",
  "ALTER TABLE `platform_settings` ADD COLUMN `momo_usd_rate` int",
  "ALTER TABLE `platform_settings` ADD COLUMN `momo_pay_ussd` varchar(60)",
  "ALTER TABLE `platform_settings` ADD COLUMN `momo_phone_ussd` varchar(60)",
  // v18 — customer credit limits (ideni)
  "ALTER TABLE `customers` ADD COLUMN `credit_limit_cents` int",
  // v19 — product barcodes
  "ALTER TABLE `products` ADD COLUMN `barcode` varchar(64)",
  "CREATE UNIQUE INDEX `products_org_barcode_uq` ON `products` (`organization_id`,`barcode`)",
];

/* ------------------------------------------------------------------ */
/* Step 1 — make sure the database itself exists                       */
/* ------------------------------------------------------------------ */

function parseUrl() {
  const raw = process.env.DATABASE_URL;
  if (!raw) throw new Error("DATABASE_URL is required");
  const url = new URL(raw);
  const name = decodeURIComponent(url.pathname.replace(/^\//, ""));
  if (!name) throw new Error("DATABASE_URL must include a database name.");
  return {
    name,
    host: url.hostname || "127.0.0.1",
    port: Number(url.port || (isMySql ? 3306 : 5432)),
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
  };
}

async function createMySqlDatabase(): Promise<boolean> {
  const { name, host, port, user, password } = parseUrl();
  const mysql = await import("mysql2/promise");
  let connection: Awaited<ReturnType<typeof mysql.createConnection>>;
  try {
    connection = await mysql.createConnection({ host, port, user, password, ssl: dbTlsOptions() });
  } catch (error) {
    console.warn(`[bootstrap] could not reach the MySQL server: ${describe(error)}`);
    return false;
  }
  try {
    await connection.query(
      `CREATE DATABASE IF NOT EXISTS \`${name.replace(/`/g, "")}\` ` +
        `CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`,
    );
    return true;
  } catch (error) {
    // Most likely a privileges issue — if the database is reachable anyway we
    // can still continue; the table step will fail loudly if it is not.
    console.warn(`[bootstrap] could not create MySQL database "${name}": ${describe(error)}`);
    return false;
  } finally {
    await connection.end().catch(() => {});
  }
}

async function createPostgresDatabase(): Promise<boolean> {
  const { name, host, port, user, password } = parseUrl();
  const { Client } = await import("pg");
  const client = new Client({ host, port, user, password, database: "postgres", ssl: dbTlsOptions() });
  try {
    await client.connect();
  } catch (error) {
    console.warn(`[bootstrap] could not reach the Postgres admin database: ${describe(error)}`);
    return false;
  }
  try {
    await client.query(`CREATE DATABASE "${name.replace(/"/g, "")}"`);
    return true;
  } catch (error) {
    const code = (error as { code?: string }).code;
    if (code === "42P04") return false; // already exists — exactly what we want
    console.warn(`[bootstrap] could not create Postgres database "${name}": ${describe(error)}`);
    return false;
  } finally {
    await client.end().catch(() => {});
  }
}

/* ------------------------------------------------------------------ */
/* Step 2 — advisory lock so parallel workers don't race               */
/* ------------------------------------------------------------------ */

async function acquireLock(): Promise<() => Promise<void>> {
  // Session-level locks must be taken and released on ONE dedicated
  // connection. Transaction-mode poolers (Supabase :6543, PgBouncer) can't
  // hold them at all; there we rely on the statements being idempotent.
  if (!isMySql && isTransactionPooler()) return async () => {};
  const deadline = Date.now() + 30_000;
  try {
    if (isMySql) {
      const connection = await (pool as import("mysql2/promise").Pool).getConnection();
      try {
        await connection.query("SELECT GET_LOCK(?, 30)", [LOCK_KEY]);
      } catch {
        connection.release();
        return async () => {};
      }
      return async () => {
        await connection.query("SELECT RELEASE_LOCK(?)", [LOCK_KEY]).catch(() => {});
        connection.release();
      };
    }
    const client = await (pool as import("pg").Pool).connect();
    try {
      for (;;) {
        const { rows } = await client.query("select pg_try_advisory_lock(hashtext($1)) as ok", [LOCK_KEY]);
        if (rows[0]?.ok) break;
        if (Date.now() > deadline) break; // proceed anyway — statements are idempotent
        await new Promise((resolve) => setTimeout(resolve, 250));
      }
    } catch {
      client.release();
      return async () => {};
    }
    return async () => {
      await client.query("select pg_advisory_unlock(hashtext($1))", [LOCK_KEY]).catch(() => {});
      client.release();
    };
  } catch {
    // Locks are an optimisation, not a requirement.
    return async () => {};
  }
}

/* ------------------------------------------------------------------ */
/* Step 3 — versioning, DDL and upgrades                               */
/* ------------------------------------------------------------------ */

async function databaseReachable(): Promise<boolean> {
  try {
    await db.execute(sql`select 1`);
    return true;
  } catch {
    return false;
  }
}

async function readVersion(): Promise<number> {
  try {
    const result = await db.execute(sql`select value from saledeck_meta where name = 'schema_version'`);
    const row = rowsOf<{ value: string | number }>(result)[0];
    return Number(row?.value ?? 0);
  } catch {
    // No meta table. If users exists this is a pre-versioning install (v1).
    try {
      await db.execute(sql`select 1 from users limit 1`);
      return 1;
    } catch {
      return 0;
    }
  }
}

async function writeVersion(version: number) {
  await db.execute(
    sql.raw(
      isMySql
        ? "CREATE TABLE IF NOT EXISTS `saledeck_meta` ( `name` varchar(60) NOT NULL PRIMARY KEY, `value` varchar(200) NOT NULL )"
        : 'CREATE TABLE IF NOT EXISTS "saledeck_meta" ( "name" varchar(60) PRIMARY KEY NOT NULL, "value" varchar(200) NOT NULL )',
    ),
  );
  await db.execute(sql`delete from saledeck_meta where name = 'schema_version'`);
  await db.execute(sql`insert into saledeck_meta (name, value) values ('schema_version', ${String(version)})`);
}

/**
 * Runs statements in order. "Already exists" errors are skipped. When
 * `tolerant`, any other failure (e.g. legacy data violating a new unique
 * index) is logged as a warning instead of aborting start-up.
 */
async function runStatements(statements: readonly string[], tolerant: boolean) {
  let run = 0;
  let skipped = 0;
  let warnings = 0;
  for (const statement of statements) {
    try {
      await db.execute(sql.raw(statement));
      run += 1;
    } catch (error) {
      if (isIgnorable(error)) {
        skipped += 1;
        continue;
      }
      if (tolerant) {
        warnings += 1;
        console.warn(`[bootstrap] upgrade step skipped: ${describe(error)}\n  statement: ${statement.slice(0, 160)}`);
        continue;
      }
      throw new Error(`Bootstrap DDL failed: ${describe(error)}\n  while running: ${statement.slice(0, 160)}…`);
    }
  }
  return { run, skipped, warnings };
}

/* ------------------------------------------------------------------ */
/* Public API                                                          */
/* ------------------------------------------------------------------ */

const globalForBootstrap = globalThis as typeof globalThis & {
  __saledeckBootstrap?: Promise<BootstrapResult>;
};

async function run(): Promise<BootstrapResult> {
  const started = Date.now();
  const dialect = isMySql ? ("mysql" as const) : ("postgres" as const);
  const done = (partial: Partial<BootstrapResult>): BootstrapResult => ({
    dialect,
    databaseCreated: false,
    schemaVersion: SCHEMA_VERSION,
    statementsRun: 0,
    skipped: 0,
    warnings: 0,
    durationMs: Date.now() - started,
    ...partial,
  });

  let databaseCreated = false;
  if (!(await databaseReachable())) {
    databaseCreated = isMySql ? await createMySqlDatabase() : await createPostgresDatabase();
  }
  if ((await readVersion()) >= SCHEMA_VERSION) return done({ databaseCreated });

  const release = await acquireLock();
  try {
    // Another worker may have finished while we waited for the lock.
    const version = await readVersion();
    if (version >= SCHEMA_VERSION) return done({ databaseCreated });

    const ddl = isMySql ? MYSQL_DDL : POSTGRES_DDL;
    let totals = { run: 0, skipped: 0, warnings: 0 };
    if (version === 0) {
      totals = await runStatements(ddl, false);
    } else {
      // Older install: relax legacy constraints first, then replay the DDL so
      // new tables, columns, indexes and foreign keys are added.
      const upgrade = await runStatements(isMySql ? MYSQL_UPGRADES : PG_UPGRADES, true);
      const replay = await runStatements(ddl, true);
      totals = {
        run: upgrade.run + replay.run,
        skipped: upgrade.skipped + replay.skipped,
        warnings: upgrade.warnings + replay.warnings,
      };
    }
    // Before v3 session ids were stored in plain text. They are hashed now,
    // so old rows can never match again — clear them (everyone signs in once).
    if (version > 0 && version < 3) {
      await db.execute(sql.raw("DELETE FROM sessions")).catch(() => {});
    }
    await writeVersion(SCHEMA_VERSION);

    const result = done({
      databaseCreated,
      statementsRun: totals.run,
      skipped: totals.skipped,
      warnings: totals.warnings,
    });
    console.log(
      `[bootstrap] schema v${SCHEMA_VERSION} ready on ${dialect} (from v${version}) — ` +
        `${result.statementsRun} statements, ${result.skipped} already present, ` +
        `${result.warnings} warnings, ${result.durationMs}ms`,
    );
    return result;
  } finally {
    await release();
  }
}

/** Ensures database + tables exist and are current. Safe to call from anywhere, runs once. */
export function ensureSchema(): Promise<BootstrapResult> {
  if (!globalForBootstrap.__saledeckBootstrap) {
    globalForBootstrap.__saledeckBootstrap = run().catch((error) => {
      // Allow a later request to retry rather than caching the failure forever.
      globalForBootstrap.__saledeckBootstrap = undefined;
      throw error;
    });
  }
  return globalForBootstrap.__saledeckBootstrap;
}
