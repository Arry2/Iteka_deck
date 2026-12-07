# Database

Itekadeck runs on **MySQL 8 / MariaDB 10.6+** or **PostgreSQL 13+** with no code changes — the dialect is picked from the `DATABASE_URL` scheme at runtime.

| `DATABASE_URL` prefix | Driver | Drizzle dialect |
|---|---|---|
| `mysql://` | `mysql2` | `drizzle-orm/mysql2` |
| `postgres://` / `postgresql://` | `pg` | `drizzle-orm/node-postgres` |

## The database creates and upgrades itself

There is no migration command. On the first database access each server process calls `ensureSchema()` (`src/db/bootstrap.ts`), which:

1. Creates the database named in `DATABASE_URL` if it can't connect to it (needs `CREATE` privilege; otherwise create it yourself).
2. Reads the schema version from the `saledeck_meta` table.
3. **Fresh database (v0):** runs every statement in `src/db/ddl.ts` — tables, foreign keys, indexes.
4. **Older database (v1 = 1.x, v2 = 2.0, v3 = 2.1):** runs the upgrade steps, then replays the DDL so new tables, columns, indexes and foreign keys are added. Upgrade steps that hit legacy data they can't handle are logged as warnings instead of stopping the app.
5. Records the new version. Later starts do a single `select` and stop.

An advisory lock (`GET_LOCK` / `pg_advisory_lock`) stops parallel workers from racing.

```
[bootstrap] schema v3 ready on mysql (from v2) — 45 statements, 62 already present, 0 warnings, 263ms
```

### What the v1 → v2 upgrade changes

| Change | Why |
|---|---|
| `organization_id` loses its `DEFAULT 1` on every business table | A write that forgot the tenant used to land silently in organisation 1 |
| Foreign keys from `organization_id` to `organizations` (cascade) | Deleting an organisation removes its data; orphans are impossible |
| `products.sku`, `sales.reference`, `purchases.reference` unique **per organisation** (was platform-wide) | One company's SKU no longer blocks another's |
| Unique `(organization_id, user_id)` on memberships, one settings row per organisation | Integrity |
| `email_verification_tokens.purpose` (`verify` / `reset` / `invite`) | Password reset and team invitations |
| `organization_id` nullable on `payouts`, `payout_accounts`, `email_outbox` | These belong to the platform owner, not to a tenant |
| Tenant indexes on `organization_id` | Every query filters on it |

### What the v2 → v3 upgrade changes

| Change | Why |
|---|---|
| `users`: `totp_secret`, `totp_enabled_at`, `totp_last_step`, `recovery_codes`, `password_changed_at` | Two-factor authentication |
| `sessions`: `ip`, `user_agent`; `token` now holds a SHA-256 hash | Session list; a database leak can't be replayed as live sessions |
| New `login_events` table | Sign-in history and new-device alerts (kept 180 days) |
| All existing sessions are deleted once | Old rows held raw ids, which no longer match |

### What the v3 → v4 upgrade changes

| Change | Why |
|---|---|
| `settings`: `address`, `phone`, `email`, `tax_id`, `invoice_note` | Business details and footer printed on invoices and receipts |

If an upgrade step logs a warning (for example duplicate settings rows for one organisation), fix the data and set the version back with `DELETE FROM saledeck_meta;` — the next start re-runs the upgrade.

## Seeding

`ensureSeeded()` (`src/lib/seed.ts`) runs after the schema is ready:

- **Platform owner** — if `PLATFORM_OWNER_EMAIL` is set, that account is created (with `PLATFORM_OWNER_PASSWORD`, min. 12 characters) or promoted.
- **Demo data** — only when `SEED_DEMO_DATA` is on (default outside production) **and** the database has no organisations. Two companies, eight months of sales, four demo logins.

## Files

| File | Purpose |
|---|---|
| `src/db/schema.pg.ts` | **Source of truth** for tables (Postgres syntax) |
| `src/db/schema.mysql.ts` | Generated MySQL mirror — don't edit by hand |
| `src/db/schema.ts` | Facade that exposes the active dialect's tables under one type |
| `src/db/ddl.ts` | Generated bootstrap DDL for both dialects |
| `src/db/bootstrap.ts` | Create / upgrade logic and `SCHEMA_VERSION` |
| `src/db/crud.ts` | `RETURNING` emulation for MySQL, scoped update/delete, `withTransaction` |
| `src/db/index.ts` | Connection pool + Drizzle client |
| `scripts/generate-ddl.sh` | Regenerates the MySQL mirror and `ddl.ts` (`npm run db:ddl`) |

## Changing the schema

1. Edit `src/db/schema.pg.ts`.
2. Run `npm run db:ddl` (regenerates `schema.mysql.ts` and `ddl.ts`).
3. Bump `SCHEMA_VERSION` in `src/db/bootstrap.ts`. Add `ALTER` statements to the upgrade lists for anything `CREATE TABLE IF NOT EXISTS` can't add to an existing table (new columns, changed defaults, and — on MySQL — unique keys declared inside `CREATE TABLE`).
4. Test against an empty database **and** a copy of production.

## Tenancy rules for new code

- Get the tenant with `requireOrg(session)` / `requireManager(session)` — never from the request body or query string.
- Filter every read by `organizationId`, and pass `{ where: eq(table.organizationId, orgId) }` to `updateReturning` / `deleteReturning`.
- Line-item tables (`sale_items`, `purchase_items`) have no tenant column; reach them through a parent you've already scoped.
- Anything that touches stock goes through `applyStockDeltas()` inside `withTransaction()`.

## Local database quickly

```bash
bash scripts/ensure-mysql.sh          # installs + starts MariaDB and creates a user
# or: docker run -d -p 5432:5432 -e POSTGRES_PASSWORD=postgres postgres:16
```
