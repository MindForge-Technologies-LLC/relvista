#!/usr/bin/env bash
# A daily copy of the database that does not live in Neon.
#
# The branch backups beside this (scripts/backup-branches.mjs) are fast to
# restore and are all inside the Neon project. If the project, the account or
# the provider is what is lost, they go with it. This is the copy that does
# not: a pg_dump, encrypted before it leaves the machine that made it.
#
# ## Why it is encrypted to a public key
#
# The archive holds every tenant's customer records. It is encrypted with
# `age` to a recipient — a public key — so the job that makes it cannot read
# it back, and neither can anything else that only has what CI has. The
# matching identity is held by the owner, offline. A passphrase stored as a
# CI secret beside the ciphertext would be a lock with the key taped to it.
#
# ## Why the connection is not `crm_runtime`
#
# Every tenant table has row-level security enabled *and forced*, so the
# application's role sees nothing without a tenant scope — and pg_dump, which
# turns row security off, is refused outright rather than given a partial
# dump. The dump has to be taken by a role policies do not apply to. On Neon
# that is the database owner. It is a different secret from the application's
# on purpose, and it is never set on the Worker.
#
#   BACKUP_DATABASE_URL   direct (not pooled) connection as the owner role
#   BACKUP_AGE_RECIPIENT  an age public key, age1...
#   BACKUP_DIR            where to write; default ./backup-out
set -euo pipefail

: "${BACKUP_DATABASE_URL:?Set BACKUP_DATABASE_URL to a direct owner-role connection. Nothing was done.}"
: "${BACKUP_AGE_RECIPIENT:?Set BACKUP_AGE_RECIPIENT to an age public key (age1...). Nothing was done.}"
[[ "$BACKUP_AGE_RECIPIENT" =~ ^age1[a-z0-9]{58}$ ]] || {
  echo "BACKUP_AGE_RECIPIENT is not an age public key. A secret key starts AGE-SECRET-KEY- and must never be given to this job." >&2
  exit 2
}
command -v pg_dump >/dev/null || { echo "pg_dump is not installed." >&2; exit 2; }
command -v age >/dev/null || { echo "age is not installed." >&2; exit 2; }

out="${BACKUP_DIR:-backup-out}"
stamp="$(date -u +%Y-%m-%d)"
archive="$out/crm-$stamp.dump.age"
mkdir -p "$out"

q() { psql "$BACKUP_DATABASE_URL" -v ON_ERROR_STOP=1 -tA -c "$1"; }

# pg_dump refuses a server newer than itself, with a message that names the
# host. Check first and say it plainly.
server="$(q "SHOW server_version_num")"
client="$(pg_dump --version | sed -E 's/[^0-9]*([0-9]+).*/\1/')"
if (( client < server / 10000 )); then
  echo "pg_dump $client cannot dump a PostgreSQL $(( server / 10000 )) server. Install a matching client." >&2
  exit 2
fi

# The role must be one row-level security does not apply to, or the archive
# would be refused — or worse, on a table somebody forgot to force, short.
[[ "$(q "SELECT rolbypassrls OR rolsuper FROM pg_roles WHERE rolname = current_user")" == "t" ]] || {
  echo "The backup role is subject to row-level security and cannot read every tenant. Use the owner role." >&2
  exit 2
}

migrations="$(q "SELECT count(*) FROM schema_migrations")"
latest="$(q "SELECT max(filename) FROM schema_migrations")"

# Custom format: compressed, and restorable table by table. Straight into age,
# so the plaintext never touches the disk of the machine running this.
pg_dump "$BACKUP_DATABASE_URL" --format=custom --no-password \
  | age --recipient "$BACKUP_AGE_RECIPIENT" --output "$archive"

# An empty or truncated pipe still leaves a file behind. Refuse to call that a
# backup: the header must be age's, and there must be something after it.
head -c 21 "$archive" | grep -q '^age-encryption.org/v1' || { echo "The archive is not an age file." >&2; rm -f "$archive"; exit 1; }
bytes="$(wc -c < "$archive" | tr -d ' ')"
(( bytes > 2048 )) || { echo "The archive is $bytes bytes, which is not a database." >&2; rm -f "$archive"; exit 1; }

sum="$( (sha256sum "$archive" 2>/dev/null || shasum -a 256 "$archive") | cut -d' ' -f1)"
# What is needed to judge a restore, and nothing about what is inside.
cat > "$out/crm-$stamp.manifest.json" <<JSON
{
  "archive": "crm-$stamp.dump.age",
  "sha256": "$sum",
  "bytes": $bytes,
  "taken_at": "$(date -u +%Y-%m-%dT%H:%M:%SZ)",
  "server_version_num": $server,
  "migrations": $migrations,
  "latest_migration": "$latest"
}
JSON
echo "crm-$stamp.dump.age written: $bytes bytes, $migrations migrations, sha256 $sum"
