#!/usr/bin/env bash
# Local Postgres for development and tests.
#
# Docker is not installed on this machine, so this runs a dedicated Homebrew
# PostgreSQL 16 cluster on port 5434 — away from 5432 and away from anything
# else already running locally.
#
#   scripts/dev-db.sh start | stop | status | reset | psql
set -euo pipefail

export PATH="/usr/local/opt/postgresql@16/bin:$PATH"
# macOS: without an explicit locale the postmaster dies with
# "postmaster became multithreaded during startup".
export LC_ALL=C LANG=C

PGDATA="${PGDATA:-$HOME/.local/share/salescrm-pg}"
PORT="${PGPORT:-5434}"
LOG="$PGDATA/server.log"

running() { pg_ctl -D "$PGDATA" status >/dev/null 2>&1; }

case "${1:-start}" in
  start)
    if [ ! -d "$PGDATA" ]; then
      echo "initialising cluster at $PGDATA"
      initdb -D "$PGDATA" -U postgres --auth=trust --encoding=UTF8 --locale=C >/dev/null
    fi
    if running; then
      echo "already running on port $PORT"
    else
      pg_ctl -D "$PGDATA" -o "-p $PORT" -l "$LOG" start >/dev/null
      sleep 1
      echo "started on port $PORT"
    fi

    # Roles and databases are created idempotently so a fresh machine needs
    # exactly one command. `app` is the role the application connects as and
    # is deliberately NOT a superuser: row-level security does not apply to
    # superusers, so testing as one would test nothing.
    psql -h 127.0.0.1 -p "$PORT" -U postgres -d postgres -v ON_ERROR_STOP=1 -q <<'SQL'
DO $$ BEGIN
  -- The migrator owns the schema and writes test fixtures. It carries
  -- BYPASSRLS so a test can assert what is really in a table, independent of
  -- any policy -- otherwise FORCE row-level security would hide the ground
  -- truth from the role that has to verify it.
  --
  -- This is safe precisely because it is NOT the role the application uses.
  -- `crm_runtime` below has no BYPASSRLS and owns nothing, so every policy
  -- applies to it, and that is the role every isolation test runs as.
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'crm_migrator') THEN
    CREATE ROLE crm_migrator LOGIN PASSWORD 'dev' CREATEDB BYPASSRLS;
  END IF;
  ALTER ROLE crm_migrator BYPASSRLS;
  -- Never BYPASSRLS, never a superuser, never a table owner. If this role
  -- ever gains any of those, every isolation test in the suite starts
  -- passing for the wrong reason.
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'crm_runtime') THEN
    CREATE ROLE crm_runtime LOGIN PASSWORD 'dev';
  END IF;
  ALTER ROLE crm_runtime NOBYPASSRLS NOSUPERUSER;
END $$;
SQL
    for db in salescrm_dev salescrm_test; do
      psql -h 127.0.0.1 -p "$PORT" -U postgres -d postgres -tAc \
        "SELECT 1 FROM pg_database WHERE datname='$db'" | grep -q 1 || \
        psql -h 127.0.0.1 -p "$PORT" -U postgres -d postgres -q \
          -c "CREATE DATABASE $db OWNER crm_migrator"
    done
    echo "databases: salescrm_dev, salescrm_test"
    ;;
  stop)
    running && pg_ctl -D "$PGDATA" stop >/dev/null && echo stopped || echo "not running"
    ;;
  status)
    running && echo "running on $PORT" || echo "not running"
    ;;
  reset)
    # Drops and recreates both databases. Migrations are re-applied by
    # scripts/migrate.sh; this only removes data.
    "$0" start >/dev/null
    for db in salescrm_dev salescrm_test; do
      psql -h 127.0.0.1 -p "$PORT" -U postgres -d postgres -q \
        -c "DROP DATABASE IF EXISTS $db" \
        -c "CREATE DATABASE $db OWNER crm_migrator"
    done
    echo "reset: salescrm_dev, salescrm_test"
    ;;
  psql)
    shift
    exec psql -h 127.0.0.1 -p "$PORT" -U crm_migrator -d "${PGDATABASE:-salescrm_dev}" "$@"
    ;;
  *)
    echo "usage: $0 {start|stop|status|reset|psql}" >&2; exit 1 ;;
esac
