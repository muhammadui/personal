#!/usr/bin/env bash
# Restore a backup made by backup.sh (R0-4) into an EMPTY database, then check it.
# Step-by-step instructions: docs/backup.md, "Restore a backup".
#
#   restore.sh <backup.dump.gpg> <target-database-url>
#
# The target must be a new, empty database; connect as its owner (on Neon: the project owner
# role, neondb_owner). The private backup key must be in your GnuPG keyring (or GNUPGHOME).
#
# What it does:
#   1. checks the file against its .sha256 (if the .sha256 is next to it);
#   2. decrypts it into a private temporary folder (removed on exit);
#   3. creates the app role personal_app (no login) if the server has none;
#   4. restores every table, policy and row in one transaction (nothing half-restored);
#   5. grants the app role what the migrations grant it;
#   6. moves every account's sync counter far forward, so devices that synced after the backup
#      still pull every change made from now on;
#   7. checks row-level security on every user table and prints the row counts.
#
# Needs pg_restore and psql (same major version as the dump's pg_dump, or newer) and gpg.
set -euo pipefail

if [ "$#" -ne 2 ]; then
  echo "Usage: $0 <backup.dump.gpg> <target-database-url>" >&2
  exit 2
fi
BACKUP="$1"
TARGET="$2"
[ -s "$BACKUP" ] || { echo "No backup file at $BACKUP" >&2; exit 2; }

psql_target() { psql "$TARGET" --no-psqlrc --quiet --tuples-only --no-align -v ON_ERROR_STOP=1 "$@"; }
sha256() {
  if command -v sha256sum >/dev/null 2>&1; then sha256sum "$1" | cut -d' ' -f1; else shasum -a 256 "$1" | cut -d' ' -f1; fi
}

# 1. The file is the one that was uploaded.
if [ -f "$BACKUP.sha256" ]; then
  expected="$(cut -d' ' -f1 <"$BACKUP.sha256")"
  actual="$(sha256 "$BACKUP")"
  if [ "$expected" != "$actual" ]; then
    echo "The backup file does not match $BACKUP.sha256: it is damaged or incomplete. Download it again." >&2
    exit 1
  fi
  echo "Checksum OK"
fi

# Never restore over live data.
tables="$(psql_target -c "SELECT count(*) FROM pg_tables WHERE schemaname = 'public'")"
if [ "$tables" != "0" ]; then
  echo "The target database already has $tables tables. Restore into a new, empty database." >&2
  exit 1
fi

WORK="$(mktemp -d)"
chmod 700 "$WORK"
trap 'rm -rf "$WORK"' EXIT

# 2. Decrypt.
gpg --batch --quiet --yes --output "$WORK/backup.dump" --decrypt "$BACKUP"
echo "Decrypted"

# 3. The app role is per server (on Neon, per project). Its password is not in the backup.
psql_target <<'SQL'
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'personal_app') THEN
    CREATE ROLE personal_app NOLOGIN;
  END IF;
END
$$;
SQL

# 4. Restore in one transaction: any error leaves the database empty.
pg_restore --dbname="$TARGET" --no-owner --no-privileges --single-transaction --exit-on-error "$WORK/backup.dump"
echo "Restored"

# 5. The grants from the migrations: the app role reads and writes every table except the
#    migrations log, and row-level security limits it to one user's rows.
psql_target <<'SQL'
GRANT USAGE ON SCHEMA public TO personal_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO personal_app;
REVOKE ALL ON TABLE _migrations FROM personal_app;
SQL

# 6. Devices remember the last server_version they pulled. One that synced after this backup
#    was made holds a number above the restored counter, and would skip new changes numbered
#    in between. Jumping a billion versions ahead puts every new change above any such number.
#    Gaps are harmless: devices pull "everything above my number" (docs/sync.md, Pull).
psql_target -c "UPDATE user_sync_state SET server_version = server_version + 1000000000" >/dev/null
echo "Sync counters moved forward"

# 7. Every table with a user_id column must have row-level security, forced, with a policy.
unprotected="$(psql_target <<'SQL'
SELECT string_agg(c.relname, ', ' ORDER BY c.relname)
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace AND n.nspname = 'public'
WHERE c.relkind = 'r'
  AND EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = c.oid AND a.attname = 'user_id' AND NOT a.attisdropped)
  AND c.relname NOT IN ('session', 'account')
  AND (NOT c.relrowsecurity OR NOT c.relforcerowsecurity OR NOT EXISTS (SELECT 1 FROM pg_policies p WHERE p.schemaname = 'public' AND p.tablename = c.relname));
SQL
)"
if [ -n "$unprotected" ]; then
  echo "Row-level security is missing on: $unprotected. Do not use this database." >&2
  exit 1
fi
echo "Row-level security OK"

echo "Rows per table:"
psql_target <<'SQL'
SELECT format('  %-20s %s', c.relname, (xpath('/row/n/text()', query_to_xml(format('SELECT count(*) AS n FROM public.%I', c.relname), false, true, '')))[1]::text)
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace AND n.nspname = 'public'
WHERE c.relkind = 'r'
ORDER BY c.relname;
SQL
echo "Done. See docs/backup.md for pointing the app at this database."
