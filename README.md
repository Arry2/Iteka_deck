<p align="center">
  <img src="docs/itekadeck-banner.png" alt="Itekadeck logo: three fanned cards forming the letter i, with the name itekadeck" width="100%">
</p>

# Itekadeck — Sales and Product Management System

Itekadeck is a multi-tenant web app for small businesses to manage products, customers, sales, purchases, stock and their team. Each business (an **organisation**) works in its own isolated space, and a single **platform owner** runs the whole SaaS: plans, suspensions, payouts and backups.

**Version 2.23.0** — see [CHANGELOG.md](CHANGELOG.md) for everything that changed in this release.

## Features

| Area | What it does |
|---|---|
| **Organisations** | Every sign-up gets its own organisation. People can belong to several and switch between them from the sidebar. |
| **Team & roles** | Owners and admins invite teammates by email (**owner**, **admin**, **staff**). New people choose their own password from the invite link. |
| **Products** | Catalogue with SKU (unique per organisation), cost, price, stock, reorder level and archiving. |
| **Customers** | Contacts with tiers (lead / regular / VIP), notes and lifetime value. |
| **Sales** | Multi-line invoices with discount, tax, payment method and status (paid / pending / refunded). Stock moves automatically and can never go negative. |
| **Invoices & receipts** | Printable invoice for every sale in **A4**, **A5** or **80 mm thermal receipt** format, with your business address, phone, email and TIN. Save as PDF from the print dialog. |
| **Day closing, expenses & credit** | X report any time and **Z report** to close the day (cash expected vs counted), month / quarter / year reports with profit and loss, an **Expenses** book, and **customer credit (ideni)** with limits, aging, statements and WhatsApp reminders. |
| **Devices** | Per till: thermal **receipt printers** (Bluetooth, USB, serial or the print dialog), **cash drawer** that opens after cash sales, **barcode scanners** (USB / Bluetooth, or the phone camera on Android), **weighing scales** (unit *g*, scale labels starting with 2) and **card machine / MoMo** approval codes saved with the payment. |
| **Purchases** | Purchase orders that add stock when received *(Pro and Business)*. |
| **Stock control** | Audited adjustments for restocks, returns, recounts, damage and theft *(Pro and Business)*. |
| **Reports & export** | Monthly revenue and profit charts, low-stock alerts, CSV export of sales, products, customers and purchases *(export: Pro and Business)*. |
| **Plans & billing** | Starter (free), Pro and Business with enforced limits. Card (Stripe test mode) and MTN Mobile Money. |
| **Accounts & security** | Email verification, password reset, **two-factor authentication** (authenticator app + recovery codes), active-session list with "sign out other devices", sign-in history, and email alerts for new devices and security changes. |
| **Platform admin** | Organisations and accounts across the platform: **plan prices**, **discounts**, **Pro gifts** for Starter companies, plan grants, suspension, **ban / delete accounts**, **delete companies**, JSON backups, payouts and the email outbox. Platform owner only. |
| **AI (Pro & Business)** | **AI assistant**: ask about sales, stock, customers and hires in plain words (English, Kinyarwanda, French, Swahili); answers come from the company's own records, with what each role may see. **Receipt checks**: AI reads a customer's MoMo/bank receipt and compares amount, transaction ID, who was paid and whether the ID was used before. **Write with AI**: product and vehicle descriptions from the name, details and photo. **Website chat helper**: answers visitors about products, prices, vehicles, dates and their own order (reference + phone). 500 (Pro) / 3,000 (Business) AI answers a month. |
| **Look & feel** | Calm, professional dashboard (Instrument Sans, solid surfaces, evergreen sidebar, line icons). Fresh teal brand colour, with **Light**, **Dark** and **Match device** modes (Settings → Appearance, or the gear menu). Saved per device; printed invoices and PDFs always stay light. |
| **Itekadeck contact** | Support **0785193454** · **itekadeck@gmail.com** on the home page, every dashboard and every email; **"Powered by Itekadeck 2026"** on every company website, invoice and email. A company's own contact comes from the phone and email it signed up with and can be changed in Settings. |

### Roles

| Role | Scope | Can do |
|---|---|---|
| **Platform owner** | Whole platform (`users.role = 'owner'`) | Everything in *Platform admin* and *Payouts*. Never granted by sign-up. |
| **Owner** | One organisation | Everything in that organisation, including billing and managing admins. |
| **Admin** | One organisation | Settings, billing, managing staff, deleting records. |
| **Staff** | One organisation | Record and edit sales, customers, products and stock. Cannot delete, change settings or billing. |

## Tech stack

Next.js 16 (App Router) · React 19 · TypeScript · Tailwind CSS 4 · Drizzle ORM · **MySQL/MariaDB or PostgreSQL** (picked from `DATABASE_URL`) · Nodemailer.

## Getting started

Requirements: **Node.js 20.9+** and a MySQL/MariaDB or PostgreSQL server.

```bash
npm install
cp .env.example .env          # then set DATABASE_URL (and APP_BASE_URL)
npm run dev                   # http://localhost:3000 (or your computer's network address)
```

There is no migration command. On first start the app creates the database (if the user is allowed to), all tables and indexes, and — in development — three demo companies. Databases created by earlier versions are upgraded automatically (see [DATABASE.md](DATABASE.md)).

### Demo accounts (development only)

When `SEED_DEMO_DATA` is on (the default outside production) and the database is empty, these accounts are created with the password **`password123`**:

| Email | Sees |
|---|---|
| `owner@saledeck.io` | Platform admin console only (plans, accounts, payouts) — no company's sales or stock |
| `dana@saledeck.io` | Owner of *Northwind Traders* (Business, Sales deck + Online shop) — sales, stock and the shop at `/shop/northwind` |
| `ravi@saledeck.io` | Staff at Northwind — records sales, can't delete or change billing |
| `lena@saledeck.io` | Owner of *Kigali Electronics* (Starter, Sales deck only) — a separate company with its own data |
| `moses@saledeck.io` | Owner of *Iteka Logistics* (Business, Logistics only) — fleet, bookings, `/shop/iteka-logistics` |
| `nadia@saledeck.io` | Shop manager at Northwind — products, photos, sale prices, discount codes and shop settings (branding stays with owners/admins) |
| `eric@saledeck.io` | Dispatcher at Iteka — bookings and hand-overs only |

Website customers have their own accounts, one per company site: `amani@example.com` (same password) can sign in at `/shop/northwind/account` and at `/shop/iteka-logistics/account` — two separate accounts with separate orders and bookings.

Each account sees only its own company, exactly like real customers.

In production demo data is **off**. Create the platform owner with `PLATFORM_OWNER_EMAIL` and `PLATFORM_OWNER_PASSWORD` instead.

## Configuration

All settings are environment variables — the full list with comments is in [`.env.example`](.env.example).

| Variable | Needed | Purpose |
|---|---|---|
| `DATABASE_URL` | **yes** | `mysql://…` or `postgresql://…` |
| `APP_BASE_URL` | **yes in production** | Public URL used in email links |
| `AUTH_SECRET` | **yes in production** | 32+ random characters; encrypts two-factor secrets. Keep it stable |
| `PLATFORM_OWNER_EMAIL` / `_PASSWORD` | recommended | Creates or promotes the platform owner on boot |
| `PASSWORD_BREACH_CHECK` | no | `false` disables the breached-password check (default on) |
| `SMTP_*` | **yes in production** | Without SMTP, verification, invite and reset emails are only stored in the outbox |
| `SEED_DEMO_DATA` | no | Demo companies and logins. Default: on in dev, off in production |
| `GROQ_API_KEY` | no | Turns on the AI features with Groq (free plan, daily limits). Default model `qwen/qwen3.8-27b` |
| `ANTHROPIC_API_KEY` | no | Turns on the AI features with Claude (paid). Default `claude-haiku-5-5`. With both keys, `AI_PROVIDER` picks (`groq` or `anthropic`); `AI_MODEL` overrides the model; `AI_FAKE=1` for tests only (ignored in production) |
| `ALLOW_SANDBOX_PAYMENTS` | no | Fake cards / simulated MoMo. Default: on in dev, off in production |
| `STRIPE_SECRET_KEY` | no | `sk_test_…` only — live card payments need Stripe Checkout (not included) |
| `MTN_MOMO_*`, `MTN_DISBURSEMENT_*` | no | Live MTN Mobile Money collection and payouts. One country per deployment (`MTN_MOMO_TARGET_ENV`, e.g. `mtnrwanda`) |
| `MTN_MOMO_USD_RATE` | **yes for live MoMo** (non-USD) | Local currency per 1 USD, used to convert plan prices (e.g. `3700` for UGX) |

## Scripts

| Command | Purpose |
|---|---|
| `npm run dev` | Development server |
| `npm run build` / `npm start` | Production build and server |
| `npm run check` | TypeScript + ESLint |
| `npm run db:ddl` | Regenerate the MySQL schema mirror and bootstrap DDL after editing `src/db/schema.pg.ts` |
| `npm run theme` | Regenerate the colour theme (brand teal + dark mode) in `src/app/globals.css` from `scripts/gen-theme.mjs` |
| `npm run test:smoke` | 100-check end-to-end test against a running server (see below) |
| `npm run test:security` | 25 security checks (start the server with `REQUIRE_2FA=admins`) |
| `npm run test:fleet` | 55 fleet, bookings and online-shop checks |
| `npm run test:platform` | 86 checks for products per company, roles, photos, sale prices, discount codes, customer accounts and branding |
| `npm run reset-passwords` | Reset demo or chosen account passwords, 2FA and lockouts — see *Resetting passwords* |
| `npm run remove-non-demo` | Delete every account, company and website customer that isn't demo data — see *Removing non-demo data* |
| `npm run test:owner` | 53 checks for the Itekadeck contact, sign-up contacts, owner prices, discounts, Pro gifts, ban/delete and link codes |
| `npm run test:payments` | 75 checks for date rules, part payments, proofs of payment, balance reminders, grouped vehicle listings, guest tracking, offline sync and the public pages |
| `npm run test:devices` | 23 checks for product barcodes, payment references and the Devices pages (also runs `test:devices-unit`: 29 printer, drawer, scanner and scale byte checks) |
| `npm run test:notify` | 98 checks for notifications, fleet reminders, customer email confirmation, invoices and refunds (server needs `CRON_SECRET`, `REMINDERS=off`) |

### Smoke test

Start a server against a **throw-away database** with demo data and sandbox payments on, and SMTP unset, then run the test:

```bash
SEED_DEMO_DATA=true ALLOW_SANDBOX_PAYMENTS=true npm start      # terminal 1
BASE_URL=http://localhost:3000 npm run test:smoke              # terminal 2
```

It checks tenant isolation, stock integrity under failures, roles, plan limits, billing, invitations, verification, password reset, two-factor sign-in, the password policy, session management, CSP, CSV export and rate limiting. It passes on both MariaDB 10.11 and PostgreSQL 16.

## Project structure

```text
src/
├── app/
│   ├── api/                 # Route handlers (all tenant-scoped through requireOrg)
│   │   ├── auth/            # login, mfa, logout, register, password (forgot/reset/invite)
│   │   ├── account/         # two-factor setup, sessions & sign-in history
│   │   ├── team/            # organisation members and invitations
│   │   ├── export/          # CSV export
│   │   ├── admin/           # platform owner endpoints
│   │   └── …                # products, customers, sales, purchases, stock, settings, …
│   ├── dashboard/           # The app (server pages + client components)
│   ├── forgot-password/  reset-password/  verify-email/  login/  register/
├── components/              # UI kit, sidebar, charts, workspace (currency/role) context
├── db/
│   ├── schema.pg.ts         # Source of truth for the schema
│   ├── schema.mysql.ts      # Generated mirror (npm run db:ddl)
│   ├── ddl.ts               # Generated bootstrap DDL
│   ├── bootstrap.ts         # Create / upgrade the database at start-up
│   └── crud.ts              # Dialect-portable writes + transactions
├── lib/                     # auth, tenancy helpers, inventory, documents, payments, email, seed
└── proxy.ts                 # Content-Security-Policy nonces + redirects signed-out visitors
scripts/                     # DDL generator, smoke test, local MariaDB helper
```

## Security model

- **Tenant isolation.** The organisation id always comes from the session (`requireOrg`), never from the request. Every query and every update/delete is filtered by it, so another company's record is simply "not found". `organization_id` columns have no default and a foreign key, so a missed tenant fails loudly.
- **Consistent stock.** Sales, purchases and adjustments run in database transactions. Stock decrements are conditional, so overselling is rejected rather than silently clamped.
- **Accounts.** scrypt password hashes. New passwords need 10+ characters, can't be common or contain your email, and are checked against known breaches (k-anonymity — the password never leaves the server). Optional **two-factor authentication** (RFC 6238 TOTP, replay-protected, secrets encrypted with AES-256-GCM) with 10 single-use recovery codes; a password-reset link never bypasses 2FA.
- **Sessions.** Random 256-bit ids stored only as SHA-256 hashes, HttpOnly + SameSite cookies (Secure in production). Changing or resetting a password signs out other devices; users can see their sessions and sign out the others.
- **Monitoring.** Every sign-in attempt is logged (kept 180 days) and shown to the user; email alerts for new devices, password changes, 2FA changes and recovery-code use. Failed logins and 2FA codes are rate-limited.
- **Emailed links** (verify, reset, invite, 2FA challenge) are single-use and stored as SHA-256 digests.
- **Billing.** Only owners/admins change plans. MoMo confirmations use the plan stored with the payment and settle at most once. Sandbox payments are off in production.
- **What strangers can see.** Invoice links use unguessable codes (`/invoice/s_…`, `/account/invoice/i_…`, AES-encrypted with `AUTH_SECRET`) instead of record numbers. Production builds ship no source maps and no console logging; server code, SQL and secrets never reach the browser. Note that no website can hide the code a browser runs — the protection is that every request is checked on the server.
- **Web.** Nonce-based Content-Security-Policy (`strict-dynamic`, no inline scripts, `frame-ancestors 'none'`), HSTS in production, `X-Frame-Options`, `nosniff`, Referrer/Permissions policies, HTML-escaped emails, CSV formula neutralisation, parameterised SQL everywhere.

## Modules

Each company chooses which products it uses when it signs up — **Sales**, **Logistics**, **Shop**, or any combination — and can change it later under *Settings → Your platform*. Menus, roles and APIs follow that choice.

- **Sales, customers, products, purchases, stock control** — with invoices and receipts.
- **Fleet & bookings** — cars, SUVs, vans, pickups, trucks, buses, motorbikes and equipment for hire; an availability calendar, live quotes, drivers, deposits, payments and a confirm → on hire → returned flow. Double bookings are impossible, even for simultaneous requests.
- **Online shop** — a public storefront per company (`/shop/<company>`) for equipment sales (cart, checkout, pay on delivery or mobile money) and vehicle hire requests with live availability. Orders become pending sales that reserve stock; requests appear in Bookings; owners and admins are emailed. Prices are always computed on the server and cost prices are never shown.
- **Your brand** — each company sets its logo, colour, headline, About text and web address; the storefront, customer area and the company's own workspace use them.
- **Photos, sale prices and discount codes** — up to 6 photos per product or vehicle, online sale prices with end dates, and codes for shop orders and/or hire (percent or fixed, minimum order, dates, usage limit).
- **Customer accounts** — shoppers and renters sign up on a company's site (with email confirmation) to track orders and bookings, cancel requests and reset passwords. Accounts are per company and separate from staff logins.
- **Notifications** — a bell for staff and a Notifications tab for customers: new orders and requests, status changes, cancellations, refund requests. Status updates and cancellations stay in the platform.
- **Fleet reminders** — pick-up, return-due and overdue reminders by email and in-app, hourly on a normal server or daily via Vercel Cron.
- **Invoices** — issued when the customer confirms the order was delivered or the hire finished (in their account + by email, printable), or by staff. A refund declines the invoice and returns stock.

### Roles

| Role | Can |
|---|---|
| Owner | Everything, including billing, products in use, and admins |
| Admin | Everything except billing and managing admins |
| Sales staff | Sales, customers, products and stock — no deleting, billing or team |
| Dispatcher | Bookings, pick-ups, returns and customers — sees the fleet but can't change it (Logistics) |
| Shop manager | Products, photos, sale prices, discount codes and shop settings — no billing, team or branding (Shop / Logistics) |

See [SECURITY.md](SECURITY.md) for every protection and the go-live checklist, [DEPLOY-FREE.md](DEPLOY-FREE.md) to host it free with HTTPS, [DEPLOY-VERCEL.md](DEPLOY-VERCEL.md) for Vercel + Supabase, and [DEPLOYMENT.md](DEPLOYMENT.md) for general deployment notes.

## Resetting passwords

Locked out, or demo passwords changed during testing? Run this on the server (or any machine whose `.env` has the right `DATABASE_URL`):

```bash
npm run reset-passwords                 # all demo accounts back to password123
npm run reset-passwords -- --dry-run    # preview only
npm run reset-passwords -- --email you@company.rw --password "A-New-Strong-Password"
npm run reset-passwords -- --all --password "A-New-Strong-Password" --confirm   # every staff account
```

Each reset also turns off two-factor sign-in (add `--keep-2fa` to keep it), signs the account out everywhere and clears sign-in lockouts. Add `--customers` with `--all` to include website customer accounts. `password123` is accepted only for the demo accounts; real accounts need a password of 12+ characters. On Vercel, run it from your computer with the production `DATABASE_URL` in `.env`.

## Removing non-demo data

To clear out test sign-ups and keep only the demo data, back up the database, then:

```bash
npm run remove-non-demo                                   # preview: lists what would be deleted
npm run remove-non-demo -- --confirm                      # delete it
npm run remove-non-demo -- --keep you@company.rw --confirm   # also keep this account and its company
npm run remove-non-demo -- --keep-customers --confirm     # keep website customer accounts
```

It deletes the accounts people signed up with, the companies they created (with all of those companies' products, sales, fleet, bookings and invoices) and website customer accounts, in one transaction. The demo accounts and companies, the demo customer and every platform owner account are always kept. Deleting can't be undone.

## Known limitations

- **Card payments** are Stripe *test mode* only. Accepting real cards needs Stripe Checkout or Elements plus a webhook.
- **Rate limits** are stored in the database, so they hold across server processes; make sure your proxy sets `X-Forwarded-For`.
- **Two-factor authentication** is required for owners and admins in production by default (`REQUIRE_2FA`, optional in development); website customers sign in with a password only.
- **Photos** are stored in the database (about 100–300 KB each after in-browser resizing). Fine for small catalogues; for thousands of photos, move them to object storage.
- On Vercel's free plan reminders run once a day (cron limit); a normal server runs them hourly.
- Refunds are recorded in Itekadeck; the money itself is returned the way it was paid (cash or mobile money) — there's no automatic mobile-money reversal.
- The CSP allows inline *styles* (charts and Next.js need them); inline *scripts* are blocked.
- **Currencies** are per organisation for display. Plans are priced in USD; mobile money converts them with a fixed rate you set (`MTN_MOMO_USD_RATE`), so update it when exchange rates move.
- Inviting an existing Itekadeck user adds them straight away (they are notified by email); there is no accept/decline step.


## Installable app and offline use

Itekadeck installs as an app on Android, iPhone/iPad, Windows, Mac and Linux from the browser (menu → **Install app**, or **Settings → Install the app** in the dashboard). The same app works offline:

| Offline | How |
| --- | --- |
| Open any dashboard page (including Platform admin) | Pages are saved on the device as you use them, and the main pages are saved ahead every 3 hours |
| Record counter sales and print a receipt | Kept on the device (IndexedDB) and sent when the connection returns |
| Add and edit products | Same queue |
| Everything else (refunds, bookings, team, owner actions) | Shows the saved copy; changes need the internet |

Each offline change carries a device id (`client_ref`), so a sale or product sent twice is saved once. A change the server refuses when it syncs (for example, stock ran out) stays in the sync list with the reason, to retry or discard. Signing out removes saved pages from the device.

Code: `public/sw.js` (service worker), `src/app/manifest.ts`, `src/components/pwa.tsx` (install, sync status), `src/lib/offline-queue.ts`, `src/lib/client.ts` (`offline` option of `api()`).

Ready-made apps around it:

| System | File | Source |
| --- | --- | --- |
| Android 7+ | `Itekadeck-<version>.apk` (about 50 KB) | `android/` (see `android/README.md`) |
| Windows | `Itekadeck-Portable-<version>.exe` | `desktop/` |
| Linux | `Itekadeck-<version>.AppImage` | `desktop/` |
| iPhone, iPad, Mac | Install from the browser (Safari: Add to Home Screen / Add to Dock) | — |

Public pages: `/why`, `/terms`, `/privacy`. Operator name, address and certificate numbers are placeholders in `src/lib/legal.ts`.
