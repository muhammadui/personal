import { base64ToBytes, encodeStroke, newId } from "@personal/core"
import { afterEach, describe, expect, it } from "vitest"
import * as Y from "yjs"
import { PersonalDb, deleteLocalData } from "../data/db"
import { Store } from "../data/store"
import { coalesceDocOutbox } from "../sync/doc-coalesce"
import { SyncEngine } from "../sync/engine"
import { FakeSyncServer } from "../sync/fake-server"
import { loadDoc } from "../sync/note-docs"
import { compactPageDoc } from "./compact"
import {
  addPage,
  createNotebook,
  deletePage,
  listPages,
  movePage,
  openPageDoc,
  restorePage,
  setBookmark,
  setPageTitle,
  setPaper,
  setTabColour,
  writePageCache,
} from "./notebook"
import { addStroke, eraseStrokes, pageMaps, pageRenderModel, patchStrokes } from "./page-doc"
import { containsBytes, penStroke } from "./test-ink"

const cleanup: (() => Promise<void> | void)[] = []
afterEach(async () => {
  for (const c of cleanup.splice(0)) await c()
})

function device(server: FakeSyncServer, name: string) {
  const dbName = `${newId()}-${name}`
  const db = new PersonalDb(dbName)
  const store = new Store(db, name)
  const engine = new SyncEngine(store, { fetch: server.fetch, openSocket: () => null })
  cleanup.push(async () => {
    engine.stop()
    db.close()
    await deleteLocalData(dbName)
  })
  return { db, store, engine }
}

const ids = async (store: Store, noteId: string) => (await listPages(store, noteId)).map((p) => p.id)
const unwrap = <T>(r: { ok: true; value: T } | { ok: false; message: string }): T => {
  if (!r.ok) throw new Error(r.message)
  return r.value
}

describe("notebook pages (records)", () => {
  it("creates a notebook with an A4 first page, and a whiteboard with one endless page", async () => {
    const { store } = device(new FakeSyncServer(), "a")
    const nb = await createNotebook(store, { title: "Biology" })
    expect(await store.db.notes.get(nb.noteId)).toMatchObject({ kind: "notebook", cover: "cover-navy", plain_text: null, title: "Biology" })
    expect(await store.db.note_pages.get(nb.pageId)).toMatchObject({ note_id: nb.noteId, width_pt: 595.28, height_pt: 841.89, paper: "lined", bookmarked: false })
    const wb = await createNotebook(store, { kind: "whiteboard" })
    expect(await store.db.note_pages.get(wb.pageId)).toMatchObject({ width_pt: null, height_pt: null, paper: "blank" })
    const more = await addPage(store, wb.noteId)
    expect(more.ok ? "ok" : more.error).toBe("whiteboard")
    // Every write went through the outbox.
    expect(await store.db.outbox.count()).toBe(4)
  })

  it("adds, reorders, trashes and restores pages; settings are plain record fields", async () => {
    const { store } = device(new FakeSyncServer(), "a")
    const { noteId, pageId: p1 } = await createNotebook(store, { paper: "grid" })
    const p2 = unwrap(await addPage(store, noteId))
    const p3 = unwrap(await addPage(store, noteId, { after: p1, paper: "dotted" }))
    const p0 = unwrap(await addPage(store, noteId, { after: null }))
    expect(await ids(store, noteId)).toEqual([p0, p1, p3, p2])
    expect((await store.db.note_pages.get(p2))?.paper).toBe("grid") // copied from the neighbour
    expect((await store.db.note_pages.get(p3))?.paper).toBe("dotted")

    unwrap(await movePage(store, p2, null))
    unwrap(await movePage(store, p0, p3))
    expect(await ids(store, noteId)).toEqual([p2, p1, p3, p0])

    await deletePage(store, p1)
    expect(await ids(store, noteId)).toEqual([p2, p3, p0])
    expect((await listPages(store, noteId, true)).map((p) => p.id)).toContain(p1)
    await restorePage(store, p1)
    expect(await ids(store, noteId)).toEqual([p2, p1, p3, p0])

    await setBookmark(store, p3, true)
    await setTabColour(store, p3, "tab-red")
    await setPaper(store, p3, { paper: "cornell", paper_spacing_pt: 24 })
    unwrap(await setPageTitle(store, p3, "  Mitosis  "))
    expect(await store.db.note_pages.get(p3)).toMatchObject({ bookmarked: true, tab_colour: "tab-red", paper: "cornell", paper_spacing_pt: 24, title: "Mitosis" })
  })

  it("re-spaces ranks when there is no room left between two pages", async () => {
    const { store } = device(new FakeSyncServer(), "a")
    const { noteId, pageId: first } = await createNotebook(store)
    const last = unwrap(await addPage(store, noteId))
    const inserted: string[] = []
    for (let i = 0; i < 400; i++) inserted.push(unwrap(await addPage(store, noteId, { after: first })))
    const order = await ids(store, noteId)
    expect(order).toEqual([first, ...inserted.reverse(), last])
    for (const p of await listPages(store, noteId)) expect(p.rank.length).toBeLessThanOrEqual(64)
  }, 60_000)

  it("two devices reorder offline and end with the same order; trashing the notebook keeps every page", async () => {
    const server = new FakeSyncServer()
    const a = device(server, "a")
    const b = device(server, "b")
    const { noteId, pageId: p1 } = await createNotebook(a.store)
    const p2 = unwrap(await addPage(a.store, noteId))
    const p3 = unwrap(await addPage(a.store, noteId))
    await a.engine.syncNow()
    await b.engine.syncNow()
    unwrap(await movePage(a.store, p3, null))
    unwrap(await movePage(b.store, p1, p3))
    unwrap(await addPage(b.store, noteId, { after: null }))
    await a.engine.syncNow()
    await b.engine.syncNow()
    await a.engine.syncNow()
    expect(await ids(a.store, noteId)).toEqual(await ids(b.store, noteId))
    expect(new Set(await ids(a.store, noteId)).size).toBe(4)

    await a.store.remove("notes", noteId)
    await a.store.restore("notes", noteId)
    await a.engine.syncNow()
    await b.engine.syncNow()
    expect((await ids(b.store, noteId)).sort()).toEqual((await ids(a.store, noteId)).sort())
    expect(await ids(b.store, noteId)).toContain(p2)
  })
})

describe("page docs", { timeout: 30_000 }, () => {
  it("ink syncs between devices through the page's own doc", async () => {
    const server = new FakeSyncServer()
    const a = device(server, "a")
    const b = device(server, "b")
    const { pageId } = await createNotebook(a.store)
    const pa = openPageDoc(a.store, pageId)
    await pa.ready
    const k = unwrap(addStroke(pa.doc, penStroke(0, 0)))
    await pa.saved()
    await a.engine.syncNow()
    await b.engine.syncNow()
    const doc = await loadDoc(b.store, pageId)
    expect(pageRenderModel(doc).strokes.map((s) => s.key)).toEqual([k])
    pa.close()
  })

  it("pending page edits coalesce into one doc update per page before a push", async () => {
    const server = new FakeSyncServer()
    const a = device(server, "a")
    const { noteId, pageId: p1 } = await createNotebook(a.store)
    const p2 = unwrap(await addPage(a.store, noteId))
    const d1 = openPageDoc(a.store, p1)
    const d2 = openPageDoc(a.store, p2)
    await Promise.all([d1.ready, d2.ready])
    for (let i = 0; i < 10; i++) {
      addStroke(d1.doc, penStroke(i * 100, 0))
      addStroke(d2.doc, penStroke(i * 100, 500))
    }
    await d1.saved()
    await d2.saved()
    expect(await a.db.doc_outbox.count()).toBe(20)
    expect(await coalesceDocOutbox(a.store)).toBe(18)
    const rows = await a.db.doc_outbox.toArray()
    expect(rows.map((r) => r.note_id).sort()).toEqual([p1, p2].sort())
    await a.engine.syncNow()
    expect(server.docs.filter((d) => d.noteId === p1)).toHaveLength(1)
    expect(pageRenderModel(await loadDoc(a.store, p1)).strokes).toHaveLength(10)
    d1.close()
    d2.close()
  })

  it("compaction garbage-collects erased strokes and orphan patches, locally and on the server", async () => {
    const server = new FakeSyncServer()
    const a = device(server, "a")
    const b = device(server, "b")
    const { pageId } = await createNotebook(a.store)
    const pa = openPageDoc(a.store, pageId)
    await pa.ready
    const secret = penStroke(424_242, 171_717, 50)
    const secretBytes = (encodeStroke(secret) as { ok: true; value: Uint8Array }).value
    const gone = unwrap(addStroke(pa.doc, secret))
    const kept = unwrap(addStroke(pa.doc, penStroke(0, 0)))
    await pa.saved()
    await a.engine.syncNow()
    await b.engine.syncNow()
    // b moves the stroke while a erases it: erase wins, b's patch is an orphan.
    const pb = openPageDoc(b.store, pageId)
    await pb.ready
    patchStrokes(pb.doc, [gone], { affine: [1, 0, 0, 1, 5, 5] })
    await pb.saved()
    eraseStrokes(pa.doc, [gone])
    await pa.saved()
    await b.engine.syncNow()
    await a.engine.syncNow()
    await b.engine.syncNow()
    expect(containsBytes(server.docs.map((d) => base64ToBytes(d.update)).reduce((x, y) => new Uint8Array([...x, ...y])), secretBytes)).toBe(true)

    expect(await compactPageDoc(a.store, pageId, { minUpdates: 2 })).toBe(true)
    const rows = await a.db.doc_updates.where("note_id").equals(pageId).toArray()
    expect(rows).toHaveLength(1)
    expect(containsBytes(rows[0]!.update, secretBytes)).toBe(false)
    await a.engine.syncNow()
    const serverRows = server.docs.filter((d) => d.noteId === pageId)
    expect(serverRows).toHaveLength(1)
    expect(containsBytes(base64ToBytes(serverRows[0]!.update), secretBytes)).toBe(false)

    await b.engine.syncNow()
    const docA = await loadDoc(a.store, pageId)
    const docB = await loadDoc(b.store, pageId)
    expect(pageMaps(docA).patches.has(gone)).toBe(false)
    expect(pageRenderModel(docA)).toEqual(pageRenderModel(docB))
    expect(pageRenderModel(docA).strokes.map((s) => s.key)).toEqual([kept])
    // A fresh device gets the same page from the compacted server.
    const c = device(server, "c")
    await c.engine.syncNow()
    expect(pageRenderModel(await loadDoc(c.store, pageId))).toEqual(pageRenderModel(docA))
    pa.close()
    pb.close()
  })

  it("compaction waits while page edits are unpushed", async () => {
    const server = new FakeSyncServer()
    const a = device(server, "a")
    const { pageId } = await createNotebook(a.store)
    const pa = openPageDoc(a.store, pageId)
    await pa.ready
    for (let i = 0; i < 3; i++) addStroke(pa.doc, penStroke(i, i))
    await pa.saved()
    expect(await compactPageDoc(a.store, pageId, { minUpdates: 1 })).toBe(false)
    await a.engine.syncNow() // the push coalesced the three edits into one row
    expect(await compactPageDoc(a.store, pageId, { minUpdates: 2 })).toBe(false) // too few rows
    expect(await compactPageDoc(a.store, pageId, { minUpdates: 1 })).toBe(true)
    expect(await a.db.doc_outbox.count()).toBe(1)
    pa.close()
  })

  it("thumbnails are cached for unlocked notebooks only", async () => {
    const { store } = device(new FakeSyncServer(), "a")
    const { noteId, pageId } = await createNotebook(store)
    const row = { page_id: pageId, state_hash: "h1", thumb: new Uint8Array([1, 2]), updated_at: 1 }
    expect(await writePageCache(store, row)).toBe(true)
    await store.update("notes", noteId, { locked: true })
    expect(await writePageCache(store, { ...row, state_hash: "h2" })).toBe(false)
    expect((await store.db.page_cache.get(pageId))?.state_hash).toBe("h1")
    const doc = new Y.Doc()
    expect((await setPageTitle(store, pageId, "Secret")).ok).toBe(false)
    expect((await setPageTitle(store, pageId, "Secret", doc)).ok).toBe(true)
    expect(pageMaps(doc).meta.get("title")).toBe("Secret")
    expect((await store.db.note_pages.get(pageId))?.title ?? null).toBeNull()
  })
})
