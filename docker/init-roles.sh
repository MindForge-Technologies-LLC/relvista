#!/bin/sh
# Runs once, when the Postgres volume is first created (docker-entrypoint-initdb.d).
#
# Two roles, as on Relvista Cloud (AGENTS.md):
#   crm_migrator  owns the schema and runs migrations. BYPASSRLS, never used by the app.
#   crm_runtime   what the app connects as: owns nothing, no BYPASSRLS, not a superuser. Row-level security
#                 applies to every query it makes; lib/db/client.ts refuses to serve if that ever stops being true.
set -eu
: "${CRM_MIGRATOR_PASSWORD:?set CRM_MIGRATOR_PASSWORD in .env}"
: "${CRM_RUNTIME_PASSWORD:?set CRM_RUNTIME_PASSWORD in .env}"
psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname postgres \
  -v mig="$CRM_MIGRATOR_PASSWORD" -v run="$CRM_RUNTIME_PASSWORD" <<'SQL'
CREATE ROLE crm_migrator LOGIN CREATEDB BYPASSRLS PASSWORD :'mig';
CREATE ROLE crm_runtime LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS PASSWORD :'run';
CREATE DATABASE relvista OWNER crm_migrator;
SQL
