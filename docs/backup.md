# Daily backup (R0-4)

Every night a GitHub Actions job copies the production database, encrypts the copy, and stores it in a private GitHub repo. This page covers what runs, where the backups go, how long they are kept, how to set it up once, and how to restore one.

Cost: $0. GitHub Actions minutes are free for this (one job of about two minutes a night), release files in a private repo are free, and the job reads Neon through a normal connection.

## What runs
- **When:** every night at 02:17 UTC (03:17 Lagos), from `.github/workflows/backup.yml`. You can also start it by hand: GitHub → Actions → Daily backup → Run workflow.
- **What:** `apps/api/scripts/backup/backup.sh`.
  1. `pg_dump` writes the whole database (every table, policy and row) in Postgres's own compressed format.
  2. `pg_restore --list` reads the dump back, so a broken dump is never uploaded.
  3. `gpg` encrypts it to the backup key's **public** half. Only the private half can open it, and that half is never on GitHub or the server.
  4. A `.sha256` file is written next to it, so a damaged download is caught before restoring.
- **Where:** the private repo you name in `BACKUP_REPO` (for example `personal-backups`). Each night is one release, tagged `backup-YYYY-MM-DD`, with two files: `personal-YYYY-MM-DD.dump.gpg` and `personal-YYYY-MM-DD.dump.gpg.sha256`. Running it twice on one day replaces that day's files.
- **How long:** the last 30 days, plus the last backup of each of the last 12 months, plus always the newest one. Older releases are deleted at the end of each run (`apps/api/scripts/backup/retention.ts`). Releases that are not backups are never touched.
- **If it fails:** GitHub emails you about a failed scheduled run. Until the secrets are set, the job only prints a warning and does nothing.

### What is not in the backup
- Changes made after the backup ran. Devices that have them keep them and send them again after a restore if they were not synced yet (see "After a restore").
- What the Durable Object keeps: push subscriptions and the reminder schedule. Devices register for push again on their own, and reminders are scheduled again from the restored tasks when they next sync.
- Files and photos (phase 2, stored outside Postgres).

## One-time setup (owner)
Do these once. None of the values below go into the code.

1. **Make the backup key** on your Mac (needs `brew install gnupg`):
   ```
   gpg --quick-generate-key "Personal backups" default default never
   gpg --armor --export "Personal backups" > personal-backups-public.asc
   gpg --armor --export-secret-keys "Personal backups" > personal-backups-PRIVATE.asc
   ```
   Pick a strong passphrase when asked. Put `personal-backups-PRIVATE.asc` and the passphrase in your password manager, then delete that file from the Mac. Without the private key no backup can be opened, by anyone, including you.
2. **Make a backup role on Neon.** In the Neon console, open the project → SQL Editor, and run (choose your own password):
   ```sql
   CREATE ROLE personal_backup LOGIN BYPASSRLS PASSWORD 'choose-a-long-password';
   GRANT pg_read_all_data TO personal_backup;
   ```
   The role can read every row (row-level security is forced on user tables, so it must bypass it) and cannot change anything. If Neon refuses `BYPASSRLS`, use the project's owner role (`neondb_owner`) instead. Then copy the connection string for this role from Connect, with **Connection pooling turned off** (a direct connection, host without `-pooler`).
3. **Make the private repo** on GitHub: New repository → name `personal-backups` → **Private** → Create.
4. **Make a token** for that repo only: GitHub → Settings → Developer settings → Fine-grained tokens → Generate. Repository access: only `personal-backups`. Permissions: Contents, Read and write. Set the longest expiry offered and put a reminder in your calendar to renew it.
5. **Add four secrets** to the app's repo: Settings → Secrets and variables → Actions → New repository secret.
   - `BACKUP_DATABASE_URL`: the connection string from step 2.
   - `BACKUP_PUBLIC_KEY`: the whole text of `personal-backups-public.asc`.
   - `BACKUP_REPO`: `your-github-name/personal-backups`.
   - `BACKUP_REPO_TOKEN`: the token from step 4.
6. **Run it once:** Actions → Daily backup → Run workflow. When it is green, the backups repo has a release for today.

Keep in mind: GitHub turns off scheduled jobs in a repo with no commits for 60 days, and emails you first. Re-enable it from the Actions tab.

## Restore a backup
Restore into a **new, empty** database, check it, then point the app at it. The old database is left alone, so you can go back.

1. On your Mac: `brew install postgresql@17 gnupg gh` (once).
2. Import the private key (once per Mac): `gpg --import personal-backups-PRIVATE.asc` (from your password manager).
3. Download a backup:
   ```
   gh release list --repo your-github-name/personal-backups
   gh release download backup-2026-12-07 --repo your-github-name/personal-backups
   ```
4. Make an empty database. On Neon: the project → Databases → New database (for example `personal_restored`), owner `neondb_owner`. Copy its connection string (owner role, pooling off).
5. Run, from the repo folder:
   ```
   apps/api/scripts/backup/restore.sh personal-2026-12-07.dump.gpg 'postgres://neondb_owner:…/personal_restored?sslmode=require'
   ```
   gpg asks for the key's passphrase. The script:
   - stops if the file does not match its `.sha256` ("damaged or incomplete": download it again);
   - stops if the target database is not empty;
   - restores everything in one transaction (an error leaves the database empty, not half-filled);
   - gives the app role `personal_app` its rights back;
   - moves the sync counters forward (see "After a restore");
   - checks row-level security on every user table and prints "Row-level security OK" and a row count per table.
6. Check the row counts look right (for example `user`, `records`, `doc_updates`).
7. Point the app at the restored database. Update the Hyperdrive connection string (the `personal_app` login, new database name):
   ```
   pnpm --filter api exec wrangler hyperdrive update <hyperdrive-id> --connection-string 'postgres://personal_app:…@…/personal_restored?sslmode=require'
   ```
   If you restored into a new Neon **project** (not just a new database), `personal_app` is created without a login; give it one first in the SQL Editor: `ALTER ROLE personal_app LOGIN PASSWORD '…';`.
8. Open the app, sign in, and check your notes and tasks.

### After a restore
- Devices remember how far they have synced. The restore moves every account's counter a billion steps ahead, so a device that synced after the backup still gets every change made from now on.
- A device that already has changes newer than the backup keeps them. Changes it had not sent yet are sent as usual. Changes it had sent before the failure stay on that device only; open the note and edit it to send it again.

## The restore drill
`apps/api/test/backup-drill.test.ts` runs in `pnpm test` (and CI) against a throwaway local Postgres:
1. makes a database and fills it through the API (two accounts, notes, a template, tasks, a note document, a calendar link);
2. makes a gpg key, runs `backup.sh`, checks the file is encrypted;
3. runs `restore.sh` into a second, empty database;
4. checks the same tables, row counts, rows, policies and grants; that each account sees only its own rows as `personal_app`; that the API signs in and pulls everything from the restored database; and that a device ahead of the backup still pulls new changes;
5. checks `restore.sh` refuses a non-empty database and a damaged file, and checks the retention rule.

Not covered by the drill: the GitHub job itself and Neon's role rules. The first manual run (setup step 6) checks those.
