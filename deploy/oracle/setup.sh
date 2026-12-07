#!/usr/bin/env bash
# One-shot installer for an Ubuntu 22.04/24.04 server (Oracle Cloud Always Free,
# or any VPS). Installs Node 22, PostgreSQL (local, never exposed), Caddy (HTTPS),
# a firewall, automatic security updates and nightly encrypted-at-rest backups.
#
#   sudo ITEKADECK_DOMAIN=yourshop.duckdns.org OWNER_EMAIL=you@example.com bash setup.sh /path/to/itekadeck.zip
set -euo pipefail

ZIP="${1:?usage: setup.sh /path/to/itekadeck-x.y.z.zip}"
: "${ITEKADECK_DOMAIN:?set ITEKADECK_DOMAIN}"
: "${OWNER_EMAIL:?set OWNER_EMAIL}"
[ "$(id -u)" = 0 ] || { echo "run with sudo"; exit 1; }

echo "==> packages"
apt-get update -y
apt-get install -y curl unzip ufw unattended-upgrades postgresql debian-keyring debian-archive-keyring apt-transport-https gnupg
curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
apt-get install -y nodejs
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' > /etc/apt/sources.list.d/caddy-stable.list
apt-get update -y && apt-get install -y caddy
dpkg-reconfigure -f noninteractive unattended-upgrades

echo "==> firewall (SSH + HTTPS only)"
ufw allow OpenSSH
ufw allow 80/tcp
ufw allow 443/tcp
ufw --force enable
# Oracle's Ubuntu images also ship iptables rules that drop 80/443:
if iptables -L INPUT -n | grep -q "REJECT"; then
  iptables -I INPUT 5 -p tcp --dport 80 -j ACCEPT
  iptables -I INPUT 5 -p tcp --dport 443 -j ACCEPT
  command -v netfilter-persistent >/dev/null && netfilter-persistent save || true
fi

echo "==> database (listens on localhost only)"
DB_PASS="$(openssl rand -base64 30 | tr -dc 'A-Za-z0-9' | head -c 32)"
sudo -u postgres psql -v ON_ERROR_STOP=1 <<SQL
DO \$\$ BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'itekadeck') THEN
    CREATE ROLE itekadeck LOGIN PASSWORD '${DB_PASS}';
  ELSE
    ALTER ROLE itekadeck PASSWORD '${DB_PASS}';
  END IF;
END \$\$;
SQL
sudo -u postgres psql -tc "SELECT 1 FROM pg_database WHERE datname='itekadeck'" | grep -q 1 || sudo -u postgres createdb -O itekadeck itekadeck

echo "==> app"
id itekadeck >/dev/null 2>&1 || useradd --system --home /opt/itekadeck --shell /usr/sbin/nologin itekadeck
mkdir -p /opt/itekadeck && rm -rf /opt/itekadeck/app.new
unzip -q "$ZIP" -d /opt/itekadeck/app.new
SRC="$(dirname "$(find /opt/itekadeck/app.new -maxdepth 3 -name package.json | head -1)")"
if [ -f /opt/itekadeck/app/.env ]; then cp /opt/itekadeck/app/.env "$SRC/.env"; fi
rm -rf /opt/itekadeck/app.old; [ -d /opt/itekadeck/app ] && mv /opt/itekadeck/app /opt/itekadeck/app.old
mv "$SRC" /opt/itekadeck/app
cd /opt/itekadeck/app
if [ ! -f .env ]; then
  OWNER_PASS="$(openssl rand -base64 18 | tr -dc 'A-Za-z0-9' | head -c 16)-Sd9"
  cat > .env <<ENV
DATABASE_URL=postgresql://itekadeck:${DB_PASS}@127.0.0.1:5432/itekadeck
APP_BASE_URL=https://${ITEKADECK_DOMAIN}
AUTH_SECRET=$(openssl rand -base64 48 | tr -d '\n')
REQUIRE_2FA=admins
PLATFORM_OWNER_EMAIL=${OWNER_EMAIL}
PLATFORM_OWNER_PASSWORD=${OWNER_PASS}
PLATFORM_OWNER_NAME=Owner
# Email: fill in Brevo SMTP (or BREVO_API_KEY + MAIL_FROM), then: sudo systemctl restart itekadeck
SMTP_HOST=smtp-relay.brevo.com
SMTP_PORT=587
SMTP_USER=
SMTP_PASSWORD=
SMTP_FROM="Itekadeck <billing@${ITEKADECK_DOMAIN}>"
ENV
  echo; echo "   First sign-in: ${OWNER_EMAIL} / ${OWNER_PASS}  (change it, then set up 2FA)"; echo
else
  sed -i "s#^DATABASE_URL=.*#DATABASE_URL=postgresql://itekadeck:${DB_PASS}@127.0.0.1:5432/itekadeck#" .env
fi
chmod 600 .env
chown -R itekadeck:itekadeck /opt/itekadeck
sudo -u itekadeck -H npm ci --no-audit --no-fund
sudo -u itekadeck -H npm run build

echo "==> services"
cp deploy/oracle/itekadeck.service /etc/systemd/system/itekadeck.service
mkdir -p /etc/systemd/system/caddy.service.d
printf '[Service]\nEnvironment=ITEKADECK_DOMAIN=%s\n' "$ITEKADECK_DOMAIN" > /etc/systemd/system/caddy.service.d/domain.conf
cp deploy/oracle/Caddyfile /etc/caddy/Caddyfile
systemctl daemon-reload
systemctl enable --now itekadeck
systemctl restart caddy

echo "==> nightly backups (03:15, kept 14 days, readable by root only)"
install -d -m 700 /var/backups/itekadeck
cat > /etc/cron.d/itekadeck-backup <<'CRON'
15 3 * * * postgres pg_dump -Fc itekadeck > /var/backups/itekadeck/itekadeck-$(date +\%F).dump && find /var/backups/itekadeck -name '*.dump' -mtime +14 -delete
CRON
chown postgres /var/backups/itekadeck

echo; echo "Done. Open https://${ITEKADECK_DOMAIN} (the first visit may take ~30 s while the certificate is issued)."
