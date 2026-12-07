#!/usr/bin/env bash
# Restores an existing custom-format backup into a NEW isolated local database.
# Never accepts a production target, overwrites a database, or dumps production.
set -euo pipefail
export PATH="/usr/local/opt/postgresql@16/bin:$PATH"
: "${RESTORE_ARCHIVE:?Set RESTORE_ARCHIVE to a custom-format pg_dump backup}"
: "${RESTORE_DATABASE:?Choose a new database named salescrm_restore_*}"
[[ "$RESTORE_DATABASE" =~ ^salescrm_restore_[a-z0-9_]+$ ]] || { echo 'Use an isolated salescrm_restore_* database.' >&2; exit 1; }
export PGHOST=127.0.0.1 PGPORT=5434 PGUSER=crm_migrator
export PGPASSWORD="${RESTORE_LOCAL_PASSWORD:-dev}"
createdb "$RESTORE_DATABASE"
# Ownership belongs to the local migration role; restore ACLs to verify that
# runtime access is still isolated. The local cluster must already have roles.
pg_restore --exit-on-error --no-owner --dbname="$RESTORE_DATABASE" "$RESTORE_ARCHIVE"
PGDATABASE="$RESTORE_DATABASE" MIGRATE_URL= bash scripts/migrate.sh --status
DATABASE_URL="postgresql://crm_runtime:${PGPASSWORD}@127.0.0.1:5434/${RESTORE_DATABASE}" npm run release:check
printf 'Restore verified. Retained isolated database: %s\n' "$RESTORE_DATABASE"
