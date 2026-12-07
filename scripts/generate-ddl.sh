#!/usr/bin/env bash
# Regenerates src/db/schema.mysql.ts and src/db/ddl.ts from src/db/schema.pg.ts.
# Run after editing the schema:   npm run db:ddl
set -euo pipefail
cd "$(dirname "$0")/.."

node scripts/generate-mysql-schema.mjs src/db/schema.pg.ts src/db/schema.mysql.ts

TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT

cat > "$TMP/mysql.json" <<JSON
{ "dialect": "mysql", "schema": "./src/db/schema.mysql.ts", "out": "$TMP/my",
  "dbCredentials": { "url": "mysql://user:pass@127.0.0.1:3306/db" } }
JSON
cat > "$TMP/pg.json" <<JSON
{ "dialect": "postgresql", "schema": "./src/db/schema.pg.ts", "out": "$TMP/pg",
  "dbCredentials": { "url": "postgresql://user:pass@127.0.0.1:5432/db" } }
JSON

npx drizzle-kit generate --config="$TMP/mysql.json" >/dev/null
npx drizzle-kit generate --config="$TMP/pg.json" >/dev/null

node --input-type=module -e '
import { readFileSync, writeFileSync, readdirSync } from "node:fs";
const first = (dir) => readdirSync(dir).find((f) => f.endsWith(".sql"));
const load = (dir) => readFileSync(dir + "/" + first(dir), "utf8").split("--> statement-breakpoint")
  .map((s) => s.replace(/\s+/g, " ").trim()).filter(Boolean);
// MySQL 8 has no CREATE INDEX IF NOT EXISTS; the runner ignores "duplicate key name" instead.
const my = load(process.argv[1]).map((s) => s.replace("CREATE TABLE ", "CREATE TABLE IF NOT EXISTS "));
const pg = load(process.argv[2])
  .map((s) => s.replace("CREATE TABLE ", "CREATE TABLE IF NOT EXISTS "))
  .map((s) => s.replace(/^CREATE (UNIQUE )?INDEX /, (_m, u) => `CREATE ${u ?? ""}INDEX IF NOT EXISTS `));
const block = (n, a) => `export const ${n}: readonly string[] = [\n` + a.map((s) => "  " + JSON.stringify(s)).join(",\n") + ",\n];\n";
const header = `/**
 * Idempotent bootstrap DDL for both supported dialects.
 *
 * GENERATED from src/db/schema.pg.ts by \`npm run db:ddl\` — do not edit by hand.
 * The runner in bootstrap.ts tolerates "already exists" errors, so these can
 * be replayed safely against a partially created database.
 */
`;
writeFileSync("src/db/ddl.ts", header + "\n" + block("MYSQL_DDL", my) + "\n" + block("POSTGRES_DDL", pg));
console.log(`src/db/ddl.ts: ${my.length} mysql statements, ${pg.length} postgres statements`);
' "$TMP/my" "$TMP/pg"
