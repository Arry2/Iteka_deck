# Hosting Itekadeck for free (with HTTPS)

Two free setups. Both give you HTTPS (encrypted traffic) automatically.

| | **A. Oracle Cloud Always Free** (recommended) | **B. Render + Neon** (easiest) |
|---|---|---|
| Always on | ✅ yes | ❌ sleeps after 15 min idle; ~1 min to wake |
| Email | SMTP works (port 587) | SMTP blocked → use Brevo API |
| Database | PostgreSQL on the same machine (never exposed) | Neon Postgres (TLS) |
| Domain | free `*.duckdns.org` or your own | free `*.onrender.com` |
| Reminders (pick-up/return/overdue) | every hour, built in | every hour while awake; a sleeping app catches up when it wakes |
| Effort | ~30 min, a terminal | ~15 min, all in the browser |
| Needs a card | yes (identity check, not charged) | no |

> Prefer Vercel + Supabase? See DEPLOY-VERCEL.md — note Vercel's free Hobby
> plan is for non-commercial use only, and its cron runs once a day.
>
> **Oracle's Always Free Arm allowance was reduced in June 2026** (reported as
> 2 OCPU / 12 GB instead of 4 / 24). Itekadeck needs far less: 1 OCPU and
> 6 GB is plenty. Check the current numbers on Oracle's Free Tier page.
>
> **Avoid Render's free Postgres** — it expires 30 days after creation. Use Neon
> for the database, as below.

---

## A. Oracle Cloud Always Free + Caddy

1. **Account** — sign up at cloud.oracle.com (pick a home region close to your customers; it can't be changed later).
2. **Server** — *Compute → Instances → Create*:
   image **Ubuntu 24.04**, shape **VM.Standard.A1.Flex** (Ampere, 1–2 OCPU, 6–12 GB RAM — within Always Free), upload your SSH public key. Note the public IP.
3. **Open ports** — *Networking → your VCN → subnet → Security list → Add ingress rules*: TCP **80** and **443** from `0.0.0.0/0`. (Leave 22 for SSH. Never open 5432/3306.)
4. **Domain** — at duckdns.org sign in, create e.g. `yourshop`, set it to the server IP → `yourshop.duckdns.org`. (Or point an A record of your own domain.)
5. **Upload & install** — from your PC:
   ```powershell
   scp itekadeck-2.3.0.zip ubuntu@SERVER_IP:~
   ssh ubuntu@SERVER_IP
   unzip -o itekadeck-2.3.0.zip "*/deploy/oracle/setup.sh" -d tmp && sudo ITEKADECK_DOMAIN=yourshop.duckdns.org OWNER_EMAIL=you@example.com bash tmp/*/deploy/oracle/setup.sh ~/itekadeck-2.3.0.zip
   ```
   (If the zip has no top folder, the path is `tmp/deploy/oracle/setup.sh`.)
   It prints your first owner password. Open `https://yourshop.duckdns.org`, sign in, change the password, set up 2FA.
6. **Email** — `sudo nano /opt/itekadeck/app/.env`, fill `SMTP_USER` / `SMTP_PASSWORD` (Brevo SMTP key), then
   `sudo systemctl restart itekadeck`. In Brevo → *Security → Authorised IPs*, add the server's IP (or turn the restriction off).
7. **MoMo / other settings** — same `.env` file, then restart.

**Updating later:** upload the new zip and run the same `setup.sh` command; it keeps `.env` and the database.
**Logs:** `sudo journalctl -u itekadeck -f`. **Backups:** `/var/backups/itekadeck/` — copy them off the server now and then:
`scp ubuntu@SERVER_IP:/var/backups/itekadeck/*.dump .` (run `sudo chmod o+r` on a file first, or copy as root).

---

## B. Render (app) + Neon (database)

1. **Code on GitHub** — create a *private* repo and push the Itekadeck folder (the `.gitignore` already excludes `.env`).
2. **Database** — neon.tech → new project → copy the connection string (`postgresql://…?sslmode=require`).
3. **Email** — Render's free tier blocks SMTP, so in Brevo create an **API key** (*SMTP & API → API Keys*) and verify a sender address.
4. **App** — render.com → *New → Blueprint* → choose the repo (it reads `render.yaml`). Fill in:
   - `DATABASE_URL` — the Neon string
   - `APP_BASE_URL` — `https://itekadeck-xxxx.onrender.com` (shown after the first deploy; edit and redeploy)
   - `PLATFORM_OWNER_EMAIL` / `PLATFORM_OWNER_PASSWORD`
   - `BREVO_API_KEY`, `MAIL_FROM="Itekadeck <you@your-domain.com>"`
   `AUTH_SECRET` is generated for you — don't change it later.
5. Open the URL, sign in, change the password, set up 2FA.

Note: the free instance sleeps when unused, so the first visit after a quiet
spell takes about a minute. Neon's free compute also sleeps and wakes in about a second.

---

## Moving your current data (XAMPP MySQL → hosted Postgres)

Itekadeck creates the tables itself, so the simplest path is a fresh start on the
server. To carry data over, use **Platform owner → Export** for CSVs, or ask for
a migration script.
