#!/usr/bin/env node
/**
 * Resets account passwords directly in the database. Run it on the server (or
 * any machine with DATABASE_URL), never from the web.
 *
 *   npm run reset-passwords                       demo accounts → password123 (default)
 *   npm run reset-passwords -- --dry-run          show what would change, change nothing
 *   npm run reset-passwords -- --email a@b.rw --password "New-Strong-Pass-1"
 *                                                 one account (repeat --email for more)
 *   npm run reset-passwords -- --all --password "New-Strong-Pass-1" --confirm
 *                                                 EVERY staff account (add --customers for website accounts too)
 *
 * For each account it resets: the password, two-factor sign-in (unless --keep-2fa),
 * all sessions (signed out everywhere) and failed-sign-in lockouts.
 * Reads DATABASE_URL (and DATABASE_SSL / DATABASE_SSL_CA) from the environment or .env.
 */
import { randomBytes, scryptSync } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";

const DEFAULT_PASSWORD = "password123";
const DEMO_STAFF = [
  "owner@saledeck.io",
  "dana@saledeck.io",
  "ravi@saledeck.io",
  "lena@saledeck.io",
  "moses@saledeck.io",
  "nadia@saledeck.io",
  "eric@saledeck.io",
];
const DEMO_CUSTOMERS = ["amani@example.com"];

/* ---------------- arguments ---------------- */
const argv = process.argv.slice(2);
const flag = (name) => argv.includes(name);
const values = (name) =>
  argv.flatMap((a, i) => (a === name && argv[i + 1] ? [argv[i + 1]] : []));
if (flag("--help") || flag("-h")) {
  console.log(
    readFileSync(new URL(import.meta.url))
      .toString()
      .split("*/")[0]
      .replace(/^#!.*\n\/\*\*?/, "")
      .replace(/^ \* ?/gm, ""),
  );
  process.exit(0);
}
const dryRun = flag("--dry-run");
const all = flag("--all");
const withCustomers = flag("--customers");
const keep2fa = flag("--keep-2fa");
const emails = values("--email").map((e) => e.trim().toLowerCase());
const password = values("--password")[0] ?? DEFAULT_PASSWORD;

function fail(message) {
  console.error(`\n✗ ${message}\n`);
  process.exit(1);
}

if (all && !flag("--confirm"))
  fail("--all resets EVERY account. Add --confirm if you really mean it.");
if ((all || emails.length) && password === DEFAULT_PASSWORD) {
  fail(
    `"${DEFAULT_PASSWORD}" is only allowed for the demo accounts. Real accounts need --password with a strong password (12+ characters).`,
  );
}
if (password !== DEFAULT_PASSWORD && password.length < 12)
  fail("Use a password of at least 12 characters.");

/* ---------------- environment ---------------- */
function loadDotEnv() {
  for (const file of [".env.local", ".env"]) {
    if (!existsSync(file)) continue;
    for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
      const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
      if (!m || process.env[m[1]] !== undefined) continue;
      process.env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, "$2");
    }
  }
}
loadDotEnv();
const url = process.env.DATABASE_URL;
if (!url) fail("DATABASE_URL is not set (put it in .env or the environment).");
const isMysql = /^mysql/i.test(url);

function tlsOptions() {
  const host = (() => {
    try {
      return new URL(url).hostname;
    } catch {
      return "";
    }
  })();
  const raw = (process.env.DATABASE_SSL ?? "").trim().toLowerCase();
  const sslmode = (() => {
    try {
      return new URL(url).searchParams.get("sslmode");
    } catch {
      return null;
    }
  })();
  let mode = "verify";
  if (
    ["off", "false", "disable"].includes(raw) ||
    sslmode === "disable" ||
    ["localhost", "127.0.0.1", "::1", ""].includes(host)
  )
    mode = "off";
  else if (
    ["require", "no-verify"].includes(raw) ||
    (/(^|\.)supabase\.(co|com)$/i.test(host) && !process.env.DATABASE_SSL_CA)
  )
    mode = "require";
  if (mode === "off") return undefined;
  let ca = process.env.DATABASE_SSL_CA?.trim();
  if (ca && !ca.includes("-----BEGIN")) ca = readFileSync(ca, "utf8");
  return {
    rejectUnauthorized: mode === "verify",
    minVersion: "TLSv1.2",
    ...(ca ? { ca: ca.replace(/\\n/g, "\n") } : {}),
  };
}
function cleanUrl(u) {
  try {
    const parsed = new URL(u);
    for (const k of [
      "sslmode",
      "sslrootcert",
      "sslcert",
      "sslkey",
      "ssl",
      "uselibpqcompat",
      "pgbouncer",
    ])
      parsed.searchParams.delete(k);
    return parsed.toString();
  } catch {
    return u;
  }
}

/* ---------------- database ---------------- */
let query, close;
try {
  if (isMysql) {
    const mysql = await import("mysql2/promise");
    const conn = await mysql.createConnection({
      uri: cleanUrl(url),
      ssl: tlsOptions(),
    });
    query = async (sql, params = []) => {
      const [rows] = await conn.query(
        sql.replace(/\$\d+/g, "?").replace(/"/g, "`"),
        params,
      );
      return Array.isArray(rows) ? rows : [rows];
    };
    close = () => conn.end();
  } else {
    const { default: pg } = await import("pg");
    const client = new pg.Client({
      connectionString: cleanUrl(url),
      ssl: tlsOptions(),
    });
    await client.connect();
    query = async (sql, params = []) => (await client.query(sql, params)).rows;
    close = () => client.end();
  }
} catch (error) {
  fail(
    `Can't connect to the database (${error.code ?? error.message}). Check DATABASE_URL and that the database is running.`,
  );
}
const inList = (n, start = 1) =>
  Array.from({ length: n }, (_, i) => `$${i + start}`).join(", ");
const hash = (pw) => {
  const salt = randomBytes(16).toString("hex");
  return `${salt}:${scryptSync(pw, salt, 64).toString("hex")}`;
};

try {
  /* ---- who ---- */
  let staff, customers;
  if (all) {
    staff = await query(`SELECT id, email, name FROM "users" ORDER BY id`);
    customers = withCustomers
      ? await query(
          `SELECT id, email, name, organization_id FROM "shop_customers" ORDER BY id`,
        )
      : [];
  } else {
    const staffEmails = emails.length ? emails : DEMO_STAFF;
    const customerEmails = emails.length ? emails : DEMO_CUSTOMERS;
    staff = await query(
      `SELECT id, email, name FROM "users" WHERE lower(email) IN (${inList(staffEmails.length)}) ORDER BY id`,
      staffEmails,
    );
    customers = await query(
      `SELECT id, email, name, organization_id FROM "shop_customers" WHERE lower(email) IN (${inList(customerEmails.length)}) ORDER BY id`,
      customerEmails,
    );
  }
  if (!staff.length && !customers.length)
    fail(
      emails.length
        ? "No account has that email."
        : "No demo accounts found in this database.",
    );

  console.log(
    `\n${dryRun ? "DRY RUN — nothing will change.\n" : ""}Database: ${isMysql ? "MySQL" : "PostgreSQL"}`,
  );
  console.log(
    `New password: ${password === DEFAULT_PASSWORD ? `${DEFAULT_PASSWORD} (demo default)` : "(the one you gave)"}`,
  );
  console.log(
    `Two-factor sign-in: ${keep2fa ? "kept" : "turned off (set it up again after signing in)"}\n`,
  );
  for (const u of staff)
    console.log(`  staff     ${u.email.padEnd(32)} ${u.name}`);
  for (const c of customers)
    console.log(
      `  customer  ${c.email.padEnd(32)} ${c.name} (company #${c.organization_id})`,
    );
  if (!all && !emails.length) {
    const found = new Set(staff.map((u) => u.email.toLowerCase()));
    const missing = DEMO_STAFF.filter((e) => !found.has(e));
    if (missing.length) {
      console.log(`\n  ! Not in this database: ${missing.join(", ")}`);
      console.log("    Start the app once with SEED_DEMO_DATA=true (version 2.8.3 or later) to add them, then run this again.");
    }
  }

  if (!dryRun) {
    const now = new Date();
    for (const u of staff) {
      const sets = [
        `"password_hash" = $1`,
        `"password_changed_at" = $2`,
        `"is_blocked" = $3`,
      ];
      const params = [hash(password), now, false];
      if (!keep2fa)
        sets.push(
          `"totp_secret" = NULL`,
          `"totp_enabled_at" = NULL`,
          `"totp_last_step" = NULL`,
          `"recovery_codes" = NULL`,
        );
      await query(
        `UPDATE "users" SET ${sets.join(", ")} WHERE id = $${params.length + 1}`,
        [...params, u.id],
      );
      await query(`DELETE FROM "sessions" WHERE "user_id" = $1`, [u.id]);
    }
    for (const c of customers) {
      await query(
        `UPDATE "shop_customers" SET "password_hash" = $1 WHERE id = $2`,
        [hash(password), c.id],
      );
      await query(`DELETE FROM "shop_sessions" WHERE "shop_customer_id" = $1`, [
        c.id,
      ]);
    }
    // Failed-sign-in counters are hashed, so clear them all: they only count attempts.
    await query(`DELETE FROM "rate_limits"`);
    console.log(
      `\n✓ Reset ${staff.length} staff and ${customers.length} customer account${customers.length === 1 ? "" : "s"}. Everyone affected was signed out.`,
    );
    if (password === DEFAULT_PASSWORD)
      console.log(
        "  Demo password is public — never use the demo accounts for real data.",
      );
  }
  console.log("");
} finally {
  await close();
}
