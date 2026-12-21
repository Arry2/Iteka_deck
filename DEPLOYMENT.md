# Deploying Itekadeck

A `.tech` domain has no special hosting requirements — it's a standard gTLD.
Everything below applies to any domain.

## Minimum requirements

| Requirement | Detail |
|---|---|
| **Node.js** | 20 or newer (built and tested on 22.x) |
| **RAM** | 512 MB minimum; 1 GB recommended for a comfortable build |
| **Disk** | ~700 MB for `node_modules` plus ~200 MB for `.next` |
| **Database** | MySQL 8 / MariaDB 10.6+ **or** PostgreSQL 13+. Can be empty — the app creates the database and all tables on first boot |
| **HTTPS** | Required. See the warning below |

There is **no migration step**. `npm run build && npm start` brings up a
working database, and databases created by older versions are upgraded in
place on the first start (see DATABASE.md). If you change the schema, edit
`src/db/schema.pg.ts`, run `npm run db:ddl`, bump `SCHEMA_VERSION` in
`src/db/bootstrap.ts` and add any upgrade statements there.

## Required production environment

```bash
NODE_ENV=production                 # set by most hosts automatically
DATABASE_URL=mysql://…              # or postgresql://…
APP_BASE_URL=https://yourdomain.tld
AUTH_SECRET=<32+ random characters — keep it stable and secret>
PLATFORM_OWNER_EMAIL=you@yourdomain.tld
PLATFORM_OWNER_PASSWORD=<12+ characters, change it after first login>
SMTP_HOST=… SMTP_PORT=587 SMTP_USER=… SMTP_PASSWORD=… SMTP_FROM="Itekadeck <no-reply@yourdomain.tld>"
# Leave SEED_DEMO_DATA and ALLOW_SANDBOX_PAYMENTS unset (they default to off in production).
```

The **Platform admin** page shows a *Security checklist* when anything above
is missing or unsafe.

## Upgrading from 2.0 to 2.1

1. Back up the database, then set `AUTH_SECRET` (see `.env.example`).
2. Deploy and restart. The log shows `[bootstrap] schema v3 ready … (from v2)`.
3. **Everyone is signed out once** — session ids are now stored hashed, so
   old sessions can't be matched. Users simply sign in again.
4. Turn on two-factor authentication for the platform owner and ask
   organisation owners to do the same (they see a reminder banner).

## Upgrading an existing 1.x deployment

1. **Back up the database** (`mysqldump` / `pg_dump`).
2. Deploy the new code, `npm ci && npm run build`, restart. On the first
   request the log shows `[bootstrap] schema v2 ready … (from v1)`.
3. Set `PLATFORM_OWNER_EMAIL` to your own address (an existing account is
   promoted) and restart, or keep using your existing owner account.
4. **1.x seeded public demo logins with the password `password123` —
   including a platform owner account.** Sign in as the platform owner,
   change that password in *Settings* immediately, then suspend the demo
   accounts you don't need from *Platform admin → Accounts*.
5. Outstanding email-verification links sent by 1.x stop working (tokens are
   now stored hashed). Affected users can press *Resend verification email*.

## ⚠️ HTTPS is not optional

`src/lib/auth.ts` sets the session cookie with
`secure: process.env.NODE_ENV === "production"`.

**If you serve over plain HTTP in production, the browser will refuse the
cookie and login will silently fail** — you'll submit credentials, get a 200,
and be dumped back on the login page with no error.

So: put the app behind TLS (Let's Encrypt via Caddy or Nginx, or a platform
that terminates TLS for you). Do not test a production build over `http://`.

## ⚠️ `APP_BASE_URL` must be set correctly

Email links are built from it. If it's unset, emails point at
`http://localhost:3000`, so clicking a verification link on your phone does
nothing. Set it to your real domain, with `https://` and no trailing slash.

## Option 1 — VPS (most control, cheapest to run)

For Hetzner, DigitalOcean, Vultr, Contabo, etc.

```bash
# 1. Server setup
sudo apt update && sudo apt install -y nodejs npm nginx   # or use Caddy
sudo npm i -g pm2

# 2. Database (pick one)
#    PostgreSQL:
sudo apt install -y postgresql
sudo -u postgres psql -c "CREATE USER itekadeck WITH PASSWORD 'strongpass';"
sudo -u postgres psql -c "ALTER USER itekadeck CREATEDB;"   # lets the app self-bootstrap
#    Or MySQL — see scripts/ensure-mysql.sh for the equivalent grants

# 3. App
git clone <your-repo> /var/www/itekadeck && cd /var/www/itekadeck
cp .env.example .env && chmod 600 .env && nano .env   # see "Required production environment"
npm ci
npm run build

# 4. Run it under pm2 so it survives reboots
pm2 start "npm start" --name itekadeck
pm2 save && pm2 startup

# 5. DNS — point your domain at the server
#    A record:  yourdomain.tech  ->  <server IP>
#    Confirm with: dig +short yourdomain.tech

# 6. TLS — Caddy is the least effort (automatic Let's Encrypt)
#    Install Caddy, then /etc/caddy/Caddyfile:
#      yourdomain.tech {
#          reverse_proxy 127.0.0.1:3000
#      }
#    sudo systemctl reload caddy
```

## Option 2 — Railway / Render / Fly.io

The simplest all-in-one route, since one platform hosts both the app and the
database.

1. Push the repo to GitHub.
2. Create a web service from the repo.
   - Build command: `npm ci && npm run build`
   - Start command: `npm start`
3. Attach a managed PostgreSQL or MySQL plugin/add-on.
4. In the service's environment settings, set `DATABASE_URL` (usually
   injected automatically), `APP_BASE_URL`, `PLATFORM_OWNER_*` and `SMTP_*`.
5. Add your custom domain in the service settings; the platform provides the
   DNS records to create and provisions TLS.

## Option 3 — Vercel + managed database

Works because this is a standard Next.js App Router app.

1. Import the repo into Vercel.
2. Add a database — Neon, Supabase, or Vercel Postgres.
3. Set the variables from "Required production environment" in Project →
   Settings → Environment Variables.
4. Add your `.tech` domain under Project → Settings → Domains and create the
   DNS records Vercel shows you.

Notes for serverless: each instance runs the bootstrap check once (a single
`select` once the schema is current), guarded by an advisory lock. Login rate
limiting is in memory, so on serverless it is per instance — put a WAF or
platform rate limit in front of `/api/auth/*`.

## Post-deploy checklist

```bash
# 1. Health — confirms the DB connected and the schema is current
curl https://yourdomain.tld/api/health
# → {"ok":true,"dialect":"mysql","tables":21,"bootstrap":{"schemaVersion":3,…}}

# 2. The app shell is protected
curl -I https://yourdomain.tld/dashboard     # expect 307 → /login

# 3. Security headers (expect CSP with a nonce, HSTS, X-Frame-Options)
curl -sI https://yourdomain.tld/login | grep -i -E "content-security-policy|strict-transport|x-frame-options"
```

Then:

1. Sign in with `PLATFORM_OWNER_EMAIL`, change the password and turn on
   two-factor authentication in *Settings* (save the recovery codes offline).
   If you change `AUTH_SECRET` later, every 2FA user must sign in with a
   recovery code and set 2FA up again.
2. Open *Platform admin* — the security checklist should be empty.
3. Press *Send test email* and confirm it arrives.
4. Register a test business with a real address you control, verify it, and
   invite a teammate to confirm invite emails arrive.
5. Set your payout destination in *Payouts*.

## Verifying integrations are live

Sign in as the platform owner and open **Payouts**. The "Integration status"
panel shows each provider as **Live**, **Sandbox** or **Disabled**:

| Provider | Live when | Sandbox behaviour |
|---|---|---|
| Email delivery | `SMTP_HOST` + `SMTP_USER` + `SMTP_PASSWORD` set | Emails stored in the outbox, not sent |
| Card | `STRIPE_SECRET_KEY=sk_test_…` (test mode only) | Luhn + expiry + CVC validated locally — only if `ALLOW_SANDBOX_PAYMENTS` |
| MTN MoMo | `MTN_MOMO_*` set | Prompt simulated; any 6-digit code approves — only if `ALLOW_SANDBOX_PAYMENTS` |
| Owner auto-transfer | `MTN_DISBURSEMENT_*` set | Payouts recorded for manual settlement |

## Production security notes

- **MTN webhooks are not signed.** The code already treats callbacks as
  notifications only and re-confirms every payment via the status endpoint
  before crediting. Do not change that.
- **The Stripe path uses a test token, not Stripe.js.** Live keys are refused
  on purpose. Before accepting real cards, integrate Stripe Checkout or
  Elements plus a webhook so card data never touches your server — that's a
  PCI requirement.
- Keep secrets in your host's secret manager or a `chmod 600` `.env` that is
  never committed (`.gitignore` excludes every `.env*` except the example).
- Demo data is never seeded in production unless `SEED_DEMO_DATA=true`. Don't
  set it on a public server.
- Run behind a reverse proxy that sets `X-Forwarded-For`; the login rate
  limiter keys on it.
