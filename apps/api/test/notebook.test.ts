/**
 * Notebooks on the server (docs/plans/notebooks-data-model.md): note_pages records validate and
 * sync like any record, page docs (doc id = page id) go through the same log and pull byte cap,
 * and the purge job cascades note → pages → page docs and versions.
 */
import { randomBytes } from "node:crypto"
import { bytesToBase64, newId, serializeHlc, type Mutation, type PullResponse, type PushResponse } from "@personal/core"
import postgres from "postgres"
import { afterAll, describe, expect, it } from "vitest"
import { purgeTombstones } from "../src/purge"
import { pull } from "../src/sync/pull"
import { APP_DB_URL, createTestServer, uniqueEmail } from "./helpers"

const emails = Array.from({ length: 4 }, (_, i) => uniqueEmail(`nb${i}`))
const server = createTestServer({ allowedEmails: emails })
const sql = postgres(APP_DB_URL, { max: 2, onnotice: () => {}, fetch_types: false })
afterAll(async () => {
  await server.close()
  await sql.end()
})

let clock = Date.now() - 3_600_000
const hlc = () => serializeHlc({ wall: ++clock, counter: 0, deviceId: "devA" })
const now = new Date().toISOString()

async function account(i: number) {
  const { cookie, body } = await server.signUp(emails[i]!)
  return { cookie, userId: body!.user!.id }
}

async function push(cookie: string, mutations: unknown[], docUpdates: unknown[] = []) {
  const res = await server.request("/api/sync/push", { method: "POST", cookie, body: JSON.stringify({ deviceId: "devA", mutations, docUpdates }) })
  return (await res.json()) as PushResponse
}

const upsert = (table: string, recordId: string, fields: Record<string, unknown>): Mutation =>
  ({ id: newId(), table, recordId, op: "upsert", hlc: hlc(), fields }) as Mutation

const noteFields = (over: Record<string, unknown> = {}) => ({
  created_at: now,
  updated_at: now,
  title: "Biology",
  pinned: false,
  favourite: false,
  locked: false,
  kind: "notebook",
  cover: "cover-navy",
  ...over,
})
const pageFields = (noteId: string, rank: string, over: Record<string, unknown> = {}) => ({
  created_at: now,
  updated_at: now,
  note_id: noteId,
  rank,
  width_pt: 595.28,
  height_pt: 841.89,
  paper: "lined",
  bookmarked: false,
  ...over,
})
const versionFields = (noteId: string, pageId: string | null) => ({ created_at: now, updated_at: now, note_id: noteId, page_id: pageId, snapshot: "AAAA", reason: "hourly" })
const doc = (docId: string, bytes = 3) => ({ id: newId(), noteId: docId, update: bytesToBase64(new Uint8Array(randomBytes(bytes))) })

async function pullAll(cookie: string) {
  const pages: PullResponse[] = []
  let cursor = 0
  for (;;) {
    const res = await server.request(`/api/sync/pull?since=${cursor}&limit=1000`, { cookie })
    const page = (await res.json()) as PullResponse
    pages.push(page)
    cursor = page.cursor
    if (!page.hasMore) break
  }
  return { pages, changes: pages.flatMap((p) => p.changes), docs: pages.flatMap((p) => p.docs) }
}

describe("notebooks on the server", () => {
  it("accepts notebook notes and pages, rejects invalid page fields", async () => {
    const { cookie } = await account(0)
    const noteId = newId()
    const pageId = newId()
    const res = await push(cookie, [
      upsert("notes", noteId, noteFields()),
      upsert("note_pages", pageId, pageFields(noteId, "V")),
      upsert("note_pages", newId(), pageFields(noteId, "W", { paper: "graph" })),
      upsert("note_pages", newId(), pageFields(noteId, "bad rank!")),
    ])
    expect(res.applied).toHaveLength(2)
    expect(res.rejected.map((r) => r.code)).toEqual(["invalid", "invalid"])
    const { changes } = await pullAll(cookie)
    expect(changes.find((c) => c.id === pageId)?.data).toMatchObject({ note_id: noteId, rank: "V", paper: "lined" })
    expect(changes.find((c) => c.id === noteId)?.data).toMatchObject({ kind: "notebook" })
  })

  it("page docs share the log and the pull byte cap: every page is a gap-free run", async () => {
    const { cookie, userId } = await account(1)
    const pageIds = [newId(), newId(), newId()]
    // 3 pages × 4 updates of ~300 KB each = ~4.8 MB of base64: needs several pull pages.
    for (let round = 0; round < 4; round++) {
      const res = await push(cookie, [], pageIds.map((id) => doc(id, 300_000)))
      expect(res.applied).toHaveLength(3)
    }
    const { pages, docs } = await pullAll(cookie)
    expect(pages.length).toBeGreaterThan(2)
    expect(docs).toHaveLength(12)
    for (const p of pages) expect(p.docs.reduce((n, d) => n + d.update.length, 0)).toBeLessThan(2_000_000 + 400_100)
    const versions = docs.map((d) => d.serverVersion)
    expect(versions).toEqual([...versions].sort((a, b) => a - b))
    expect(new Set(docs.map((d) => d.noteId))).toEqual(new Set(pageIds))
    // The direct query agrees.
    const first = await pull(sql, userId, 0, 1000)
    expect(first.hasMore).toBe(true)
  })

  it("purge: a note older than 30 days in Trash takes its pages, their docs and its versions with it", async () => {
    const { cookie } = await account(2)
    const old = new Date(Date.now() - 40 * 86_400_000).toISOString()
    const recent = new Date(Date.now() - 2 * 86_400_000).toISOString()
    const notebook = newId()
    const keptNotebook = newId()
    const [p1, p2, p3, keptPage, trashedPage] = [newId(), newId(), newId(), newId(), newId()]
    const versionOfNotebook = newId()
    const versionOfTrashedPage = newId()
    const keptVersion = newId()
    await push(
      cookie,
      [
        upsert("notes", notebook, noteFields({ deleted_at: old })),
        upsert("note_pages", p1, pageFields(notebook, "V")),
        upsert("note_pages", p2, pageFields(notebook, "W", { deleted_at: recent })),
        upsert("note_pages", p3, pageFields(notebook, "X")),
        upsert("notes", keptNotebook, noteFields({ deleted_at: recent })),
        upsert("note_pages", keptPage, pageFields(keptNotebook, "V")),
        upsert("note_pages", trashedPage, pageFields(keptNotebook, "W", { deleted_at: old })),
        upsert("note_versions", versionOfNotebook, versionFields(notebook, p1)),
        upsert("note_versions", versionOfTrashedPage, versionFields(keptNotebook, trashedPage)),
        upsert("note_versions", keptVersion, versionFields(keptNotebook, keptPage)),
      ],
      [doc(p1), doc(p2), doc(p3), doc(keptPage), doc(trashedPage), doc(notebook)],
    )
    await purgeTombstones(sql)
    const { changes, docs } = await pullAll(cookie)
    const notebookRows = changes.filter((c) => ["notes", "note_pages", "note_versions"].includes(c.table))
    expect(notebookRows.map((c) => c.id).sort()).toEqual([keptNotebook, keptPage, keptVersion].sort())
    expect(docs.map((d) => d.noteId)).toEqual([keptPage])
  })
})
