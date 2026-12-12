# Deploying Itekadeck on Vercel + Supabase

About 20 minutes, all in the browser (plus pushing the code to GitHub).

> **Read first — the free plans' rules**
> - **Vercel Hobby (free) is for personal, non-commercial use only.** Once you
>   take paying customers you need Vercel Pro. Hobby is fine for building,
>   testing and demos.
> - **Vercel Hobby cron jobs run at most once a day** (at some point within the
>   scheduled hour). Itekadeck's reminder job (`vercel.json` →
>   `/api/cron/reminders`, 05:13 UTC ≈ 07:13 in Kigali) is designed for that: it
>   reminds about pick-ups and returns in the next 36 hours and flags overdue
>   vehicles. For hourly reminders use a normal server (DEPLOY-FREE.md, option A).
> - **Supabase Free** gives 500 MB, **no automatic backups**, and pauses a
>   project after a week with too little database activity (the daily reminder
>   job queries the database, which helps). You can resume a paused project
>   from the Supabase dashboard. **Neon Free** (1 GB, sleeps when idle but never
>   pauses for a week) works the same way — use its pooled connection string.
> - Tested setup: Itekadeck 2.4 on Postgres through a transaction-mode pooler
>   with a private CA — the same shape as Supabase.

---

## 1. Supabase — the database

1. supabase.com → **New project**. Choose a strong database password (save it)
   and the region closest to your customers.
2. Click **Connect** (top of the project) → **Transaction pooler** (port
   **6543**) → copy the URI. Replace `[YOUR-PASSWORD]` with your password.
   If the password contains `@ : / ? # %`, write those characters URL-encoded
   (`@` → `%40`, `#` → `%23`, `%` → `%25`) — or pick a password of letters and digits.
   ```
   postgresql://postgres.abcdefgh:YourPassword@aws-0-eu-central-1.pooler.supabase.com:6543/postgres
   ```
3. **Project Settings → Database → SSL Configuration → Download certificate.**
   Open the downloaded `.crt` file in Notepad and copy *all* of it (from
   `-----BEGIN CERTIFICATE-----` to `-----END CERTIFICATE-----`). This lets
   Itekadeck verify it's really talking to Supabase.
4. (Recommended) **Database → Settings → Enforce SSL on incoming connections: ON.**

Itekadeck creates all its tables on first start — don't create any yourself.
Itekadeck doesn't use Supabase Auth or the Supabase API keys; it only needs the
database.

## 2. GitHub — the code

Create a **private** repository and upload the Itekadeck folder (GitHub Desktop
→ *Add existing repository* → *Publish*, keep "private" ticked).
`.env` is in `.gitignore`, so your local secrets are not uploaded — keep it that way.

## 3. Vercel — the app

1. vercel.com → **Add New → Project** → import the repository. Framework:
   Next.js (detected). Leave build settings as they are.
2. **Environment Variables** (before the first deploy):

   | Name | Value |
   |---|---|
   | `DATABASE_URL` | the Supabase transaction-pooler URI (step 1.2) |
   | `DATABASE_SSL_CA` | the whole certificate text (step 1.3) |
   | `AUTH_SECRET` | a long random value — run `node -e "console.log(require('crypto').randomBytes(48).toString('base64'))"` and paste the output. **Never change it later** (2FA secrets are encrypted with it). |
   | `APP_BASE_URL` | `https://your-project.vercel.app` (fix it after the first deploy if the name differs) |
   | `PLATFORM_OWNER_EMAIL` | your email |
   | `PLATFORM_OWNER_PASSWORD` | a strong first password (change it after signing in) |
   | `REQUIRE_2FA` | `admins` |
   | `CRON_SECRET` | another long random value (same command as `AUTH_SECRET`). Vercel sends it to the reminder job automatically; without it reminders don't run. |
   | `BREVO_API_KEY` + `MAIL_FROM` | Brevo API key and a verified sender, e.g. `Itekadeck <billing@your-domain.com>` — or the `SMTP_*` values you use now |
   | MoMo settings | copy `MTN_MOMO_*` from your `.env` if you use them |

   Don't add `SEED_DEMO_DATA` or `ALLOW_SANDBOX_PAYMENTS` here.
3. **Deploy.** Then **Settings → Functions → Function Region**: choose the
   region nearest your Supabase region (every page talks to the database, so
   distance = slowness). Redeploy.
4. Open `https://your-project.vercel.app/api/health` → `{"ok":true,"schemaVersion":11}`.
   In Vercel → **Settings → Cron Jobs** you should see `/api/cron/reminders`.
   Sign in with the platform owner account, change the password and set up
   two-factor (it's required).

## 4. Email

Vercel's servers have no fixed IP address, so in Brevo → **Security →
Authorised IPs**, turn IP blocking **off** (otherwise you get
`525 Unauthorized IP address`). Then Admin → *Send test email*.

## AI features (optional)

The AI assistant, receipt checks, "Write with AI" and the website chat helper
work with **Groq** (free plan) or **Claude** (paid). Only Pro and Business
companies get them, with a monthly allowance (500 / 3,000 answers per company).

### Groq (free)

1. Go to **console.groq.com**, sign up (no card needed), open **API Keys →
   Create API Key**, and copy it.
2. Vercel → Settings → Environment Variables → add `GROQ_API_KEY` with the key
   (Production). Redeploy.
3. Open **Platform admin**: the **AI features** card shows **On · Groq**.

The free plan has limits for the whole platform (all companies together), shown
under **Limits** in the Groq console: roughly 30 requests a minute, 1,000 a
day and 8,000 tokens a minute for the default model. One question can take
2–4 requests. When a limit is reached, people see "The AI has reached its
limit for now" and can try again later. When you have more customers, upgrade
in the Groq console (pay as you go) or switch to Claude.

### Claude (paid)

1. **console.anthropic.com** → Billing (add a payment method) → API keys →
   Create key.
2. Add `ANTHROPIC_API_KEY` in Vercel and redeploy. If both keys are set,
   Claude is used unless you also set `AI_PROVIDER=groq`.
3. Set a monthly spend limit in the Anthropic console (Billing → Limits).

The default Claude model costs about $0.10 per million tokens read and $0.50
per million written: roughly $1–3 per 1,000 answers.

Never set `AI_FAKE` on the live site (it's for tests and is ignored there).
Companies can switch the website chat helper off in **Settings → AI features**.
Keep keys secret like passwords: never share them in screenshots or chat.

## 5. Your own domain (optional)

Vercel → Project → **Settings → Domains** → add `app.yourshop.com` and create
the DNS record it shows. HTTPS is automatic. Update `APP_BASE_URL` and redeploy.

---

## Updating

Replace the files in your GitHub repo with the new release (keep the history)
and push — Vercel redeploys automatically and Itekadeck upgrades the database
schema on first request.

## Troubleshooting

| Symptom | Fix |
|---|---|
| `/api/health` → `Database unavailable.`, logs say `self-signed certificate` / `unable to verify` | `DATABASE_SSL_CA` is missing a line or is the wrong file — paste the full certificate again. |
| `password authentication failed` | Wrong password, or special characters not URL-encoded. |
| `Tenant or user not found` | Copy the pooler URI again — the user must look like `postgres.<project-ref>`. |
| Everything slow (~1 s per click) | Vercel function region is far from Supabase region. |
| Project paused | Supabase dashboard → *Resume project*. |
| Logs (Vercel → Project → Logs) | `[bootstrap] schema v5 ready …` should appear once after each upgrade. |

## Backups

Supabase Free has no automatic backups. Once a week, from your PC:
```
pg_dump "postgresql://postgres.abcdefgh:YourPassword@aws-0-eu-central-1.pooler.supabase.com:5432/postgres" -Fc -f itekadeck-backup.dump
```
(note port **5432**, the session pooler, for dumps).
