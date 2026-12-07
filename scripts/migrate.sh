#!/usr/bin/env bash
# Applies every pending migration in db/migrations, in filename order.
#
#   scripts/migrate.sh            apply what is pending
#   scripts/migrate.sh --status   show what is applied, pending or CHANGED
#
# Migrations are recorded with a sha256 of their contents. Editing a migration
# that has already been applied is a hard error: the database does not have
# what the file says it has, and continuing silently is how a schema and its
# history stop matching. Write a new migration instead.
set -euo pipefail

export PATH="/usr/local/opt/postgresql@16/bin:$PATH"
export LC_ALL=C LANG=C

MIGRATION_DIR="$(cd "$(dirname "$0")/.." && pwd)/db/migrations"

# Two ways in.
#
#   MIGRATE_URL=postgresql://...   a full URI, for Neon and anything else
#                                  remote that needs sslmode
#   nothing                        the local cluster on 5434
#
# A URI wins when set. Deliberately NOT named DATABASE_URL: that one is the
# application's, and it belongs to `crm_runtime`, which has no privilege to
# create a table. Running migrations as the application role would either
# fail or — worse, if somebody "fixed" it with a grant — hand the role that
# serves requests the power to rewrite the schema.
if [ -n "${MIGRATE_URL:-}" ]; then
  TARGET="$MIGRATE_URL"
  LABEL="$(printf '%s' "$MIGRATE_URL" | sed -E 's#^(postgres(ql)?://)[^@]+@#\1***@#')"
else
  HOST="${PGHOST:-127.0.0.1}"
  PORT="${PGPORT:-5434}"
  DB="${PGDATABASE:-salescrm_dev}"
  USER="${PGUSER:-crm_migrator}"
  export PGPASSWORD="${PGPASSWORD:-dev}"
  TARGET="postgresql://$USER@$HOST:$PORT/$DB"
  LABEL="$USER@$HOST:$PORT/$DB"
fi

psql_mig() { psql "$TARGET" -v ON_ERROR_STOP=1 -tA "$@"; }
checksum() { shasum -a 256 "$1" | cut -d' ' -f1; }

psql_mig -q <<'SQL'
CREATE TABLE IF NOT EXISTS schema_migrations (
  filename   text PRIMARY KEY,
  sha256     text NOT NULL,
  applied_at timestamptz NOT NULL DEFAULT now()
);
SQL

applied="$(psql_mig -c "SELECT filename || ' ' || sha256 FROM schema_migrations")"

if [ "${1:-}" = "--status" ]; then
  for file in "$MIGRATION_DIR"/*.sql; do
    name="$(basename "$file")"
    if echo "$applied" | grep -q "^$name "; then
      if echo "$applied" | grep -q "^$name $(checksum "$file")$"; then
        echo "  applied   $name"
      else
        echo "  CHANGED   $name  <- already applied, but the file has been edited"
      fi
    else
      echo "  pending   $name"
    fi
  done
  exit 0
fi

rendered="$(mktemp)"
trap 'node -e '\''require("node:fs").unlinkSync(process.argv[1])'\'' "$rendered"' EXIT
count=0
for file in "$MIGRATION_DIR"/*.sql; do
  [ -e "$file" ] || continue
  name="$(basename "$file")"
  sum="$(checksum "$file")"

  if echo "$applied" | grep -q "^$name "; then
    if ! echo "$applied" | grep -q "^$name $sum$"; then
      echo "ERROR: $name has already been applied but its contents have changed." >&2
      echo "       Write a new migration rather than editing a shipped one." >&2
      exit 1
    fi
    continue
  fi

  echo "applying $name"
  node "$MIGRATION_DIR/../../scripts/migration-sql.mjs" "$file" > "$rendered"
  # Schema and ledger commit together. A failed migration leaves neither
  # partial DDL nor a checksum claiming that unfinished work was applied.
  psql "$TARGET" -v ON_ERROR_STOP=1 --single-transaction -q -f "$rendered" \
    -c "INSERT INTO schema_migrations (filename, sha256) VALUES ('$name', '$sum')"
  count=$((count + 1))
done

echo "$count migration(s) applied; schema up to date  [$LABEL]"
