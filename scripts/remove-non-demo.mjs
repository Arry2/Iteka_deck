#!/usr/bin/env node
/**
 * Deletes everything that isn't demo data: accounts people signed up with,
 * the companies they created (with all of those companies' data) and website
 * customer accounts. Run it on the server (or any machine with DATABASE_URL).
 *
 *   npm run remove-non-demo                       preview only — shows what would be deleted
 *   npm run remove-non-demo -- --confirm          delete it
 *   npm run remove-non-demo -- --keep you@company.rw --confirm
 *                                                 also keep these accounts (repeat --keep);
 *                                                 companies they belong to are kept too
 *   npm run remove-non-demo -- --keep-customers --confirm
 *                                                 keep website customer accounts
 *
 * Always kept: the demo accounts and demo companies (Northwind Traders, Kigali
 * Electronics, Iteka Logistics), the demo website customer, and every platform
 * owner account. A company is kept if any kept account is a member of it.
 * Deleting can't be undone — back up the database first.
 * Reads DATABASE_URL (and DATABASE_SSL / DATABASE_SSL_CA) from the environment or .env.
 */
import { existsSync, readFileSync } from "node:fs";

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

const argv = process.argv.slice(2);
const flag = (name) => argv.includes(name);
const values = (name) => argv.flatMap((a, i) => (a === name && argv[i + 1] ? [argv[i + 1]] : []));
if (flag("--help") || flag("-h")) {
  console.log(
    readFileSync(new URL(import.meta.url)).toString().split("*/")[0].replace(/^#!.*\n\/\*\*?/, "").replace(/^ \* ?/gm, ""),
  );
  process.exit(0);
}
const confirm = flag("--confirm");
const keepCustomers = flag("--keep-customers");
const keepEmails = values("--keep").map((e) => e.trim().toLowerCase());
const known = new Set(["--confirm", "--keep-customers", "--keep", "--help", "-h", ...keepEmails]);
const unknown = argv.filter((a) => !known.has(a) && !argv.some((b, i) => b === "--keep" && argv[i + 1] === a));
function fail(message) {
  console.error(`\n✗ ${message}\n`);
  process.exit(1);
}
if (unknown.length) fail(`Unknown option: ${unknown.join(" ")}. Run with --help to see the options.`);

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
const inList = (n, start = 1) => Array.from({ length: n }, (_, i) => `$${i + start}`).join(", ");

try {
  const keepStaff = [...new Set([...DEMO_STAFF, ...keepEmails])];
  const keepShoppers = [...new Set([...DEMO_CUSTOMERS, ...keepEmails])];
  const users = await query(`SELECT id, email, name, role FROM "users" ORDER BY id`);
  const kept = users.filter((u) => keepStaff.includes(u.email.toLowerCase()) || u.role === "owner");
  const keptIds = new Set(kept.map((u) => Number(u.id)));
  const doomedUsers = users.filter((u) => !keptIds.has(Number(u.id)));

  const orgs = await query(`SELECT id, name, slug FROM "organizations" ORDER BY id`);
  const members = await query(`SELECT organization_id, user_id FROM "memberships"`);
  const keptOrgIds = new Set(members.filter((m) => keptIds.has(Number(m.user_id))).map((m) => Number(m.organization_id)));
  const doomedOrgs = orgs.filter((o) => !keptOrgIds.has(Number(o.id)));
  const keptOrgs = orgs.filter((o) => keptOrgIds.has(Number(o.id)));

  const shoppers = keepCustomers ? [] : await query(`SELECT id, email, name, organization_id FROM "shop_customers" ORDER BY id`);
  // Customers of deleted companies go with their company.
  const doomedShoppers = shoppers.filter((c) => keptOrgIds.has(Number(c.organization_id)) && !keepShoppers.includes(c.email.toLowerCase()));
  const goneWithCompanies = shoppers.filter((c) => !keptOrgIds.has(Number(c.organization_id))).length;
  const orgName = new Map(orgs.map((o) => [Number(o.id), o.name]));

  console.log(`\n${confirm ? "" : "PREVIEW — nothing is deleted. Add --confirm to delete.\n"}Database: ${isMysql ? "MySQL" : "PostgreSQL"}\n`);
  console.log("Kept:");
  for (const u of kept) console.log(`  account   ${u.email.padEnd(34)} ${u.name}${u.role === "owner" ? "  (platform owner)" : ""}`);
  for (const o of keptOrgs) console.log(`  company   ${o.name} (/shop/${o.slug})`);
  const missing = keepEmails.filter((e) => !users.some((u) => u.email.toLowerCase() === e) && !shoppers.some((c) => c.email.toLowerCase() === e));
  if (missing.length && !keepCustomers) console.log(`  ! No account has: ${missing.join(", ")}`);

  console.log("\nTo delete:");
  if (!doomedUsers.length && !doomedOrgs.length && !doomedShoppers.length && !goneWithCompanies) {
    console.log("  nothing — this database only has demo data.\n");
    process.exitCode = 0;
  } else {
    for (const o of doomedOrgs) console.log(`  company   ${o.name} (/shop/${o.slug}) — with all its products, sales, fleet, bookings, invoices and customers`);
    for (const u of doomedUsers) console.log(`  account   ${u.email.padEnd(34)} ${u.name}`);
    for (const c of doomedShoppers) console.log(`  customer  ${c.email.padEnd(34)} ${c.name} (website of ${orgName.get(Number(c.organization_id)) ?? "?"})`);
    if (goneWithCompanies) console.log(`  …and ${goneWithCompanies} website customer account${goneWithCompanies === 1 ? "" : "s"} of the companies above`);
    console.log(`\n  ${doomedOrgs.length} compan${doomedOrgs.length === 1 ? "y" : "ies"}, ${doomedUsers.length} team account${doomedUsers.length === 1 ? "" : "s"}, ${doomedShoppers.length + goneWithCompanies} website customer${doomedShoppers.length + goneWithCompanies === 1 ? "" : "s"}`);

    if (!confirm) {
      console.log("\nNothing was deleted. Back up the database, then run again with --confirm.");
    } else {
      await query(isMysql ? "START TRANSACTION" : "BEGIN");
      try {
        // Foreign keys cascade: a company takes all of its data with it, an account
        // its sessions and memberships; records they made elsewhere keep their history.
        const del = async (table, ids) => {
          for (let i = 0; i < ids.length; i += 500) {
            const chunk = ids.slice(i, i + 500);
            await query(`DELETE FROM "${table}" WHERE id IN (${inList(chunk.length)})`, chunk);
          }
        };
        await del("shop_customers", doomedShoppers.map((c) => Number(c.id)));
        await del("organizations", doomedOrgs.map((o) => Number(o.id)));
        await del("users", doomedUsers.map((u) => Number(u.id)));
        await query("COMMIT");
      } catch (error) {
        await query("ROLLBACK");
        fail(`Nothing was deleted — the database refused: ${error.message}`);
      }
      console.log("\n✓ Deleted. Only demo data (and the accounts you kept) remain.");
    }
    console.log("");
  }
} finally {
  await close();
}
