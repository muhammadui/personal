import { execFileSync, spawnSync } from "node:child_process"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { bytesToBase64, newId, serializeHlc, type Mutation, type PullResponse } from "@personal/core"
import postgres from "postgres"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { migrate } from "../scripts/migrate"
import { backupsToDelete } from "../scripts/backup/retention"
import { ADMIN_URL, createTestServer, uniqueEmail, type TestServer } from "./helpers"

/**
 * R0-4 restore drill: seed a throwaway database through the real API, back it up with
 * scripts/backup/backup.sh (pg_dump, then gpg to a throwaway key), restore it with restore.sh
 * into a fresh database, and check that every row, policy and grant came back and that
 * row-level security still keeps users apart. Needs pg_dump, pg_restore, psql and gpg on PATH
 * (docs/backup.md).
 */

const SCRIPTS = join(dirname(fileURLToPath(import.meta.url)), "..", "scripts", "backup")
const SRC = "personal_drill_src"
const DST = "personal_drill_dst"
const ownerUrl = (db: string) => ADMIN_URL.replace(/\/[^/]+$/, `/${db}`)
const appUrl = (db: string) => ownerUrl(db).replace(/\/\/[^@]+@/, "//personal_app:personal_app@")

const emails = [uniqueEmail("drill-a"), uniqueEmail("drill-b")]
const SECRET_TITLE = `Drill secret ${newId()}`
const now = "2026-12-07T10:00:00.000Z"
let clock = Date.now() - 3_600_000
const hlc = () => serializeHlc({ wall: ++clock, counter: 0, deviceId: "drill" })

let work = ""
let gnupg = ""
let source: TestServer
const admin = postgres(ADMIN_URL, { max: 1, onnotice: () => {} })
const users: { id: string; cookie: string }[] = []

function run(script: string, args: string[], env: Record<string, string> = {}) {
  return spawnSync("bash", [join(SCRIPTS, script), ...args], { encoding: "utf8", env: { ...process.env, GNUPGHOME: gnupg, ...env }, timeout: 120_000 })
}

function note(over: Record<string, unknown> = {}): Mutation {
  return {
    id: newId(),
    table: "notes",
    recordId: newId(),
    op: "upsert",
    hlc: hlc(),
    fields: { created_at: now, updated_at: now, title: SECRET_TITLE, plain_text: SECRET_TITLE, pinned: false, favourite: false, locked: false, ...over },
  }
}
function task(title: string): Mutation {
  return {
    id: newId(),
    table: "tasks",
    recordId: newId(),
    op: "upsert",
    hlc: hlc(),
    fields: { created_at: now, updated_at: now, title, due_has_time: false, priority: "none", status: "open", flagged: false, sort_order: 1 },
  }
}

async function snapshot(db: string) {
  const sql = postgres(ownerUrl(db), { max: 1, onnotice: () => {} })
  try {
    const tables = (await sql<{ relname: string }[]>`SELECT relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND c.relkind = 'r' ORDER BY relname`).map((r) => r.relname)
    const counts: Record<string, number> = {}
    for (const t of tables) counts[t] = Number((await sql.unsafe(`SELECT count(*)::int AS n FROM public."${t}"`))[0]!.n)
    const rls = await sql`SELECT relname, relrowsecurity, relforcerowsecurity FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND c.relkind = 'r' ORDER BY relname`
    const policies = await sql`SELECT tablename, policyname, permissive, roles::text[] AS roles, cmd, qual, with_check FROM pg_policies WHERE schemaname = 'public' ORDER BY tablename, policyname`
    const grants = await sql`SELECT table_name, privilege_type FROM information_schema.role_table_grants WHERE grantee = 'personal_app' AND table_schema = 'public' ORDER BY table_name, privilege_type`
    const records = await sql`SELECT user_id, tbl, id, data, field_hlc, server_version FROM records ORDER BY user_id, tbl, id`
    const docs = await sql`SELECT user_id, id, note_id, encode(data, 'base64') AS data, server_version FROM doc_updates ORDER BY id`
    const counters = await sql<{ user_id: string; server_version: number }[]>`SELECT user_id, server_version::int AS server_version FROM user_sync_state ORDER BY user_id`
    return { tables, counts, rls: [...rls], policies: [...policies], grants: [...grants], records: [...records], docs: [...docs], counters: [...counters] }
  } finally {
    await sql.end()
  }
}

beforeAll(async () => {
  for (const tool of ["pg_dump", "pg_restore", "psql", "gpg"]) {
    if (spawnSync(tool, ["--version"]).status !== 0) throw new Error(`The restore drill needs ${tool} on PATH (docs/backup.md)`)
  }
  for (const db of [SRC, DST]) {
    await admin.unsafe(`DROP DATABASE IF EXISTS ${db} WITH (FORCE)`)
    await admin.unsafe(`CREATE DATABASE ${db}`)
  }
  await migrate(ownerUrl(SRC), "personal_app", () => {})

  // Seed through the API, as the app would: two accounts, records, note bodies, a template, a calendar link.
  source = createTestServer({ allowedEmails: emails, dbUrl: appUrl(SRC) })
  for (const email of emails) {
    const { cookie, body } = await source.signUp(email)
    users.push({ id: body!.user!.id, cookie })
  }
  const [a, b] = users as [{ id: string; cookie: string }, { id: string; cookie: string }]
  const secretNote = note()
  const push = (cookie: string, mutations: Mutation[], docUpdates: unknown[] = []) =>
    source.request("/api/sync/push", { method: "POST", cookie, body: JSON.stringify({ deviceId: "drill", mutations, docUpdates }) })
  expect((await push(a.cookie, [secretNote, note({ title: "Standup", is_template: true }), task("Pay rent"), task("Call mum")], [{ id: newId(), noteId: secretNote.recordId, update: bytesToBase64(new TextEncoder().encode(SECRET_TITLE)) }])).status).toBe(200)
  expect((await push(b.cookie, [task("Book flights")])).status).toBe(200)
  expect((await source.request("/api/calendar/link", { method: "POST", cookie: a.cookie })).status).toBe(200)

  // Short path: gpg-agent's socket lives in the keyring folder, and macOS's temp folder is too long for one.
  work = mkdtempSync(join(process.platform === "darwin" ? "/tmp" : tmpdir(), "pdrill-"))
  gnupg = join(work, "gnupg")
  execFileSync("mkdir", ["-m", "700", gnupg])
  // A throwaway key pair, as the owner makes once (docs/backup.md), without a passphrase.
  execFileSync("gpg", ["--batch", "--quiet", "--passphrase", "", "--quick-generate-key", "Personal backup drill <drill@example.com>", "default", "default", "never"], { env: { ...process.env, GNUPGHOME: gnupg } })
  writeFileSync(join(work, "public.asc"), execFileSync("gpg", ["--armor", "--export", "drill@example.com"], { env: { ...process.env, GNUPGHOME: gnupg } }))
}, 120_000)

afterAll(async () => {
  await source?.close()
  for (const db of [SRC, DST]) await admin.unsafe(`DROP DATABASE IF EXISTS ${db} WITH (FORCE)`)
  await admin.end()
  if (gnupg) spawnSync("gpgconf", ["--homedir", gnupg, "--kill", "gpg-agent"])
  if (work) rmSync(work, { recursive: true, force: true })
})

describe("daily backup restore drill (R0-4)", () => {
  it("backs up, encrypts, decrypts and restores every row, policy and grant", async () => {
    const out = join(work, "out")
    // backup.sh encrypts in its own empty keyring with the public key only.
    const made = run("backup.sh", [ownerUrl(SRC), join(work, "public.asc"), out], { BACKUP_NAME: "drill" })
    expect(made.status, made.stderr).toBe(0)
    const file = join(out, "drill.dump.gpg")
    const bytes = readFileSync(file)
    expect(bytes.includes(Buffer.from(SECRET_TITLE))).toBe(false) // encrypted, not just compressed
    expect(readFileSync(`${file}.sha256`, "utf8")).toMatch(/^[0-9a-f]{64} {2}drill\.dump\.gpg\n$/)

    const restored = run("restore.sh", [file, ownerUrl(DST)])
    expect(restored.status, restored.stderr).toBe(0)
    expect(restored.stdout).toContain("Checksum OK")
    expect(restored.stdout).toContain("Row-level security OK")
    // Each account also has its settings and Inbox, made at sign-up: 6 + 3 records.
    expect(restored.stdout).toMatch(/records\s+9\n/)

    const [before, after] = await Promise.all([snapshot(SRC), snapshot(DST)])
    expect(after.tables).toEqual(before.tables)
    expect(after.counts).toEqual(before.counts)
    expect(before.counts.records).toBe(9)
    expect(before.counts.doc_updates).toBe(1)
    expect(before.counts.calendar_feeds).toBe(1)
    expect(after.rls).toEqual(before.rls)
    expect(after.policies).toEqual(before.policies)
    expect(after.policies.length).toBeGreaterThanOrEqual(6)
    expect(after.grants).toEqual(before.grants)
    expect(after.records).toEqual(before.records)
    expect(after.docs).toEqual(before.docs)
    expect(after.counters.map((c) => c.server_version)).toEqual(before.counters.map((c) => c.server_version + 1_000_000_000))
  })

  it("keeps users apart in the restored database, and the app works against it", async () => {
    const [a, b] = users as [{ id: string; cookie: string }, { id: string; cookie: string }]
    const app = postgres(appUrl(DST), { max: 1, onnotice: () => {} })
    try {
      const visible = (userId: string | null) =>
        app.begin(async (tx) => {
          if (userId) await tx`SELECT set_config('app.user_id', ${userId}, true)`
          return Number((await tx`SELECT count(*)::int AS n FROM records`)[0]!.n)
        })
      expect(await visible(a.id)).toBe(6)
      expect(await visible(b.id)).toBe(3)
      expect(await visible(null)).toBe(0)
      await expect(app`SELECT count(*) FROM _migrations`).rejects.toThrow(/permission denied/)
    } finally {
      await app.end()
    }

    // The restored sessions still sign the same people in, and sync reads their data.
    const restored = createTestServer({ allowedEmails: emails, dbUrl: appUrl(DST) })
    try {
      const res = await restored.request("/api/sync/pull?since=0&limit=1000", { cookie: a.cookie })
      expect(res.status).toBe(200)
      const page = (await res.json()) as PullResponse
      expect(page.changes.map((c) => c.table).sort()).toEqual(["lists", "notes", "notes", "settings", "tasks", "tasks"])
      expect(page.changes.find((c) => c.data.is_template === true)?.data.title).toBe("Standup")
      expect(page.docs).toHaveLength(1)
      const other = await restored.signIn(emails[1]!)
      expect(other.res.status).toBe(200)

      // A device that synced after the backup was made (its cursor is past the restored data)
      // still pulls a change made after the restore.
      const ahead = page.cursor + 50
      const pushed = await restored.request("/api/sync/push", { method: "POST", cookie: a.cookie, body: JSON.stringify({ deviceId: "drill", mutations: [task("After the restore")], docUpdates: [] }) })
      expect(pushed.status).toBe(200)
      const later = (await (await restored.request(`/api/sync/pull?since=${ahead}&limit=1000`, { cookie: a.cookie })).json()) as PullResponse
      expect(later.changes.map((c) => c.data.title)).toEqual(["After the restore"])
    } finally {
      await restored.close()
    }
  })

  it("refuses a damaged file and a database that is not empty", () => {
    const file = join(work, "out", "drill.dump.gpg")
    const busy = run("restore.sh", [file, ownerUrl(DST)])
    expect(busy.status).toBe(1)
    expect(busy.stderr).toContain("Restore into a new, empty database")

    writeFileSync(`${file}.sha256`, `${"0".repeat(64)}  drill.dump.gpg\n`)
    const damaged = run("restore.sh", [file, ownerUrl(SRC)])
    expect(damaged.status).toBe(1)
    expect(damaged.stderr).toContain("damaged or incomplete")
  })
})

describe("backup retention", () => {
  const days = (from: string, n: number) =>
    Array.from({ length: n }, (_, i) => `backup-${new Date(Date.parse(from) - i * 86_400_000).toISOString().slice(0, 10)}`)

  it("keeps 30 days of daily backups and the last of each month for a year", () => {
    const tags = [...days("2026-12-07", 500), "desktop-v0.2.0", "backup-latest"]
    const deleted = new Set(backupsToDelete(tags, "2026-12-07"))
    const kept = tags.filter((t) => !deleted.has(t))
    const dated = kept.filter((t) => /^backup-\d/.test(t))
    expect(dated.filter((t) => t >= "backup-2026-11-08")).toHaveLength(30)
    expect(dated.filter((t) => t < "backup-2026-11-08")).toEqual(
      ["backup-2026-10-31", "backup-2026-09-30", "backup-2026-08-31", "backup-2026-07-31", "backup-2026-06-30", "backup-2026-05-31", "backup-2026-04-30", "backup-2026-03-31", "backup-2026-02-28", "backup-2026-01-31"],
    )
    // Tags that are not dated backups are never deleted.
    expect(kept).toContain("desktop-v0.2.0")
    expect(kept).toContain("backup-latest")
    expect(deleted.has("backup-2025-12-31")).toBe(true)
  })

  it("never deletes the only backups there are, or ones dated in the future", () => {
    expect(backupsToDelete(["backup-2024-01-03", "backup-2023-05-01"], "2026-12-07")).toEqual(["backup-2023-05-01"])
    expect(backupsToDelete(["backup-2027-01-01"], "2026-12-07")).toEqual([])
    expect(() => backupsToDelete([], "yesterday")).toThrow()
  })
})
