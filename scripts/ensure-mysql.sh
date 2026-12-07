#!/usr/bin/env bash
# Brings up a local MySQL/MariaDB server for development.
#
# NOTE: this script only starts the *server* and creates a user. It does NOT
# create the database or tables — the application does that itself on first
# boot (see src/db/bootstrap.ts). Just run `npm run build && npm start`.
#
# Usage: bash scripts/ensure-mysql.sh
set -euo pipefail

DB_NAME="${DB_NAME:-app_db}"
DB_USER="${DB_USER:-itekadeck}"
DB_PASS="${DB_PASS:-itekadeck}"
SOCKET_DIR="/var/run/mysqld"
SOCKET="$SOCKET_DIR/mysqld.sock"

# ---------------------------------------------------------------- server
if ! command -v mariadbd >/dev/null 2>&1 && ! command -v mysqld >/dev/null 2>&1; then
  echo "→ installing mariadb-server"
  sudo apt-get update -qq
  sudo apt-get install -y --no-install-recommends mariadb-server mariadb-client
fi

if ! sudo mysqladmin --socket="$SOCKET" ping >/dev/null 2>&1; then
  echo "→ starting mariadbd"
  sudo mkdir -p "$SOCKET_DIR" && sudo chown mysql:mysql "$SOCKET_DIR"
  sudo -u mysql nohup mariadbd \
    --socket="$SOCKET" --port=3306 --bind-address=127.0.0.1 >/tmp/mariadb.log 2>&1 &
  for _ in $(seq 1 30); do
    sudo mysqladmin --socket="$SOCKET" ping >/dev/null 2>&1 && break
    sleep 1
  done
fi
sudo mysqladmin --socket="$SOCKET" ping

# ---------------------------------------------------------------- user
# `CREATE ON *.*` lets the application create its own database at boot.
# `ALL ON app_db.*` covers tables, indexes and seed data.
echo "→ ensuring user + privileges"
sudo mysql --socket="$SOCKET" -uroot <<SQL
CREATE USER IF NOT EXISTS '${DB_USER}'@'%' IDENTIFIED BY '${DB_PASS}';
CREATE USER IF NOT EXISTS '${DB_USER}'@'localhost' IDENTIFIED BY '${DB_PASS}';
CREATE USER IF NOT EXISTS '${DB_USER}'@'127.0.0.1' IDENTIFIED BY '${DB_PASS}';
GRANT ALL PRIVILEGES ON \`${DB_NAME}\`.* TO '${DB_USER}'@'%';
GRANT ALL PRIVILEGES ON \`${DB_NAME}\`.* TO '${DB_USER}'@'localhost';
GRANT ALL PRIVILEGES ON \`${DB_NAME}\`.* TO '${DB_USER}'@'127.0.0.1';
GRANT CREATE ON *.* TO '${DB_USER}'@'%';
GRANT CREATE ON *.* TO '${DB_USER}'@'localhost';
GRANT CREATE ON *.* TO '${DB_USER}'@'127.0.0.1';
FLUSH PRIVILEGES;
SQL

cat <<MSG

✓ MySQL server ready on 127.0.0.1:3306

  The database, tables and demo data are created by the app itself.
  Point .env at it and start the app:

      echo 'DATABASE_URL=mysql://${DB_USER}:${DB_PASS}@127.0.0.1:3306/${DB_NAME}' > .env
      npm run build && npm start

  Verify with:  curl localhost:3000/api/health
MSG
