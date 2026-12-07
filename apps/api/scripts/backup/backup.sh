#!/usr/bin/env bash
# Daily backup (R0-4): dump the database and encrypt the dump to the backup public key.
# docs/backup.md explains what runs, where backups live and how to restore one.
#
#   backup.sh <database-url> <public-key-file> <out-dir>
#
# Writes <out-dir>/<name>.dump.gpg and <out-dir>/<name>.dump.gpg.sha256, where <name> is
# $BACKUP_NAME or personal-YYYY-MM-DD (UTC). The plaintext dump only ever exists in a private
# temporary folder that is removed on exit. Only the public key is needed here: the private key
# that can read a backup is never on the machine that makes it.
#
# Needs pg_dump (same major version as the server, or newer) and gpg.
set -euo pipefail

if [ "$#" -ne 3 ]; then
  echo "Usage: $0 <database-url> <public-key-file> <out-dir>" >&2
  exit 2
fi
DATABASE_URL="$1"
PUBLIC_KEY="$2"
OUT_DIR="$3"
NAME="${BACKUP_NAME:-personal-$(date -u +%Y-%m-%d)}"

[ -s "$PUBLIC_KEY" ] || { echo "No public key at $PUBLIC_KEY" >&2; exit 2; }
mkdir -p "$OUT_DIR"

WORK="$(mktemp -d)"
chmod 700 "$WORK"
trap 'rm -rf "$WORK"' EXIT

sha256() {
  if command -v sha256sum >/dev/null 2>&1; then sha256sum "$1" | cut -d' ' -f1; else shasum -a 256 "$1" | cut -d' ' -f1; fi
}

# Custom format: compressed, and pg_restore can list and restore it table by table.
# No owners or grants: they name roles of the source server. restore.sh grants the app role again.
pg_dump --dbname="$DATABASE_URL" --format=custom --no-owner --no-privileges --file="$WORK/backup.dump"

# A dump pg_restore cannot read is not a backup.
pg_restore --list "$WORK/backup.dump" >/dev/null

# Encrypt to the public key, in a throwaway keyring so nothing is added to the caller's.
mkdir -m 700 "$WORK/gnupg"
gpg --homedir "$WORK/gnupg" --batch --quiet --yes --trust-model always \
  --recipient-file "$PUBLIC_KEY" \
  --output "$OUT_DIR/$NAME.dump.gpg" --encrypt "$WORK/backup.dump"

echo "$(sha256 "$OUT_DIR/$NAME.dump.gpg")  $NAME.dump.gpg" >"$OUT_DIR/$NAME.dump.gpg.sha256"
echo "Wrote $OUT_DIR/$NAME.dump.gpg ($(wc -c <"$OUT_DIR/$NAME.dump.gpg" | tr -d ' ') bytes)"
