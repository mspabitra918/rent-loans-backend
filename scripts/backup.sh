#!/usr/bin/env bash
# Encrypted daily backup. Cron example: 0 2 * * * /srv/rent-loan/backend/scripts/backup.sh
# Restore: openssl enc -d -aes-256-cbc -pbkdf2 -pass env:BACKUP_PASSPHRASE -in FILE | pg_restore -d DBNAME
set -euo pipefail
cd "$(dirname "$0")/.."
set -a; . ./.env; set +a
: "${BACKUP_PASSPHRASE:?Set BACKUP_PASSPHRASE (different from ENCRYPTION_KEY)}"
dir="${BACKUP_DIR:-./backups}"
mkdir -p "$dir"
umask 077
file="$dir/rent-loan-$(date -u +%Y%m%dT%H%M%SZ).dump.enc"
trap 'rm -f "$file.part"' EXIT
if [ -n "${DATABASE_URL:-}" ]; then
  source=("$DATABASE_URL")
else
  source=(-h "$DB_HOST" -p "$DB_PORT" -U "$DB_USER" "$DB_NAME")
fi
PGPASSWORD="${DB_PASSWORD:-}" pg_dump -w -Fc "${source[@]}" \
  | openssl enc -aes-256-cbc -pbkdf2 -salt -pass env:BACKUP_PASSPHRASE -out "$file.part"
mv "$file.part" "$file"
find "$dir" -name 'rent-loan-*.dump.enc' -mtime "+${BACKUP_KEEP_DAYS:-14}" -delete
echo "Saved $file"
