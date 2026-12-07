# Itekadeck security

No software is "100 % unhackable". What Itekadeck does is close the ways real
attacks on small business apps happen — stolen or guessed passwords, session
theft, one customer reading another's data, forged requests and unencrypted
traffic — and tell you when something suspicious happens.

## Authentication — who you are

| Layer | What it does |
|---|---|
| Passwords | scrypt hashes with per-user salt; 10+ characters; common, personal and breached passwords refused (Have I Been Pwned k-anonymity check). |
| Two-factor (TOTP) | Authenticator-app codes + 10 one-time recovery codes. **Required for the platform owner and every organisation owner/admin in production** (`REQUIRE_2FA=admins`, or `all` for everyone). Until it's on, the user can only reach the setup page — no data is rendered or returned. Required 2FA can't be switched off. |
| Brute-force protection | Limits per IP, per IP+email, and **per account from any IP**: 10 wrong passwords locks password sign-in for that account for 15 minutes and emails its owner. 2FA codes: 10 tries per 15 minutes. Counters live in the database, so restarts and multiple servers don't reset them. |
| Sessions | Random 256-bit token; only its SHA-256 is stored. Cookie is `__Host-` prefixed, HttpOnly, Secure, SameSite=Lax. Signed out after 2 hours idle (`SESSION_IDLE_MINUTES`) and 7 days total (`SESSION_MAX_DAYS`). Password change/reset signs out every other device; users can see and end sessions themselves. |
| Email tokens | Verification, invite, reset and 2FA-challenge tokens are single-use, short-lived and stored hashed. |
| Alerts | Emails for new-device sign-ins, password changes, 2FA on/off, recovery-code use and account lockouts. Sign-in history is visible in Settings → Security and to the platform owner. |

## Authorisation — what you may touch

Every query is scoped to the signed-in user's organisation, taken from the
session (never from the request). Roles: owner › admin › sales staff /
dispatcher / shop manager, each with its own permission list checked on the
server for every write; a company can only use the products (Sales, Logistics,
Shop) it has switched on. Suspended organisations become read-only; suspended
users are signed out. The test suites check that one company can't read, change
or delete another's records.

**Website customers** have their own accounts, sessions and cookie per company
(`itekadeck_shop_<id>`, `__Host-` in production). They never reach the business
workspace, an account at one company's site doesn't work at another's, and a
customer only sees their own orders and bookings. Passwords use the same policy
and scrypt hashing as staff; sign-in and reset are rate-limited, and the reset
reply doesn't reveal whether an email has an account.

**Photos** are checked by their real file bytes (JPEG, PNG or WebP only, 1.5 MB
max), stored in the database and served with `nosniff` and a locked-down CSP
from URLs signed with `AUTH_SECRET`, so photo IDs can't be enumerated.

## Encryption

| Where | How |
|---|---|
| Browser ↔ server | HTTPS only (Caddy/Let's Encrypt or the host's certificate) + HSTS, so browsers refuse plain HTTP. |
| Server ↔ database | TLS with certificate verification for any non-local database (`DATABASE_SSL=verify`, the default). Local databases (same machine) never touch the network. |
| Data at rest | Passwords: scrypt. Sessions, tokens, recovery codes: SHA-256. 2FA secrets: AES-256-GCM with `AUTH_SECRET`. Rate-limit keys: SHA-256 (no emails/IPs stored). Disk encryption of the database itself is provided by the host (Neon, Oracle block volumes). |
| Backups | `deploy/oracle/setup.sh` writes nightly dumps to a root-only folder, 14 days kept. Copy them off the server regularly. |

## Notifications, reminders and invoices

Notifications are stored per recipient (one staff member or one website
customer) and every read/mark-read is scoped to that person and company. A
customer can only confirm, view, print or ask to refund their *own* orders and
invoices on *that* company's site; refunds are owners/admins only. The reminder
job (`/api/cron/reminders`) answers 404 unless called with `CRON_SECRET`
(compared in constant time). Confirmation and reset links are single-use,
expire, are bound to one company and one purpose, and are stored only as
SHA-256 hashes.

## Web attacks

- **Cross-site request forgery** — writes to `/api` from another website are refused (Origin / Fetch-Metadata check) on top of SameSite cookies, and every API write must be `application/json`, which HTML forms can't send.
- **Oversized requests** — JSON bodies are capped while being read (64 KB, photos 2.2 MB).
- **Caching** — API responses are `no-store`, so shared caches and the back button never keep private data.
- **Dependencies** — Next.js 16.5.0; `npm audit --omit=dev` reports no known vulnerabilities (Dec 2026). Re-run it before each deploy.
- **Cross-site scripting** — per-request nonce Content-Security-Policy with `strict-dynamic`; React escapes output; email HTML is escaped.
- **Clickjacking / sniffing** — `frame-ancestors 'none'`, X-Frame-Options DENY, nosniff, strict Referrer-Policy, Permissions-Policy.
- **SQL injection** — every query is parameterised (Drizzle ORM).

## Your part (checklist)

1. Serve only over **HTTPS** and set `APP_BASE_URL=https://…`.
2. Keep `REQUIRE_2FA=admins` (or `all`).
3. Use a long random `AUTH_SECRET` and never share `.env`; never commit it.
4. Never set `SEED_DEMO_DATA` or `ALLOW_SANDBOX_PAYMENTS` on a public server.
5. Platform owner → Admin shows a security checklist; it should be all green.
6. Keep the server updated (the Oracle script turns on automatic security updates) and install new Itekadeck releases.
7. Keep off-site backups.

## Known limits

- Card payments are Stripe **test mode** only; MoMo live keys are per country.
- If an attacker has both a user's password **and** their phone/authenticator, they are that user — that's true of every system.
- A compromised server (stolen SSH key, leaked `.env`) exposes everything on it. Use SSH keys, not passwords, for the server.

Report a vulnerability to the platform owner's email rather than publicly.
