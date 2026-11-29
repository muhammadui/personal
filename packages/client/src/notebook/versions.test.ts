import { newId } from "@personal/core"
import { afterEach, describe, expect, it } from "vitest"
import type { Stored } from "../data/db"
import { PersonalDb, deleteLocalData } from "../data/db"
import { buildExport } from "../data/export"
import { buildSearchDocs, SearchIndex } from "../data/search"
import { Store } from "../data/store"
import { SyncEngine } from "../sync/engine"
import { FakeSyncServer } from "../sync/fake-server"
import { loadDoc } from "../sync/note-docs"
import * as Y from "yjs"
import { addPage, createNotebook, openPageDoc, setPageTitle } from "./notebook"
import { addItem, addStroke, eraseStrokes, pageRenderModel } from "./page-doc"
import { refreshPageSearchText } from "./search-text"
import { penStroke } from "./test-ink"
import { maybeHourlyPageSnapshot, pageVersionsFor, restorePageVersion, snapshotPage, versionsToPrune } from "./versions"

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

const H = 3_600_000
const version = (id: string, at: number) => ({ id, created_at: new Date(at).toISOString() }) as Stored<"note_versions">

describe("page version history", { timeout: 30_000 }, () => {
  it("retention: everything from the last 24 h (up to 10), then one per day", () => {
    const now = Date.parse("2026-11-28T12:00:00.000Z")
    const recent = Array.from({ length: 6 }, (_, i) => version(`r${i}`, now - i * H))
    const older = [
      version("d1a", now - 30 * H), // 27 Nov 06:00
      version("d1b", now - 31 * H), // same day: dropped
      version("d2a", now - 50 * H), // 26 Nov
      version("d3a", now - 75 * H), // 25 Nov
      version("d4a", now - 99 * H),
      version("d5a", now - 123 * H), // the 11th survivor: dropped by the cap of 10
    ]
    const dropped = versionsToPrune([...recent, ...older], now).map((v) => v.id)
    expect(dropped.sort()).toEqual(["d1b", "d5a"])
    const many = Array.from({ length: 14 }, (_, i) => version(`m${i}`, now - i * 60_000))
    expect(versionsToPrune(many, now).map((v) => v.id)).toEqual(["m10", "m11", "m12", "m13"])
  })

  it("hourly snapshots per page, pruned to the rules, and none for another page", async () => {
    let t = Date.parse("2026-11-20T08:00:00.000Z")
    const userId = newId()
    const db = new PersonalDb(userId)
    cleanup.push(async () => {
      db.close()
      await deleteLocalData(userId)
    })
    const store = new Store(db, "dev", () => t)
    const { noteId, pageId } = await createNotebook(store)
    const other = await addPage(store, noteId)
    const doc = new Y.Doc()
    for (let i = 0; i < 40; i++) {
      addStroke(doc, penStroke(i, i))
      await maybeHourlyPageSnapshot(store, pageId, doc, t)
      t += 2 * H
    }
    const kept = await pageVersionsFor(store, pageId)
    expect(kept.length).toBeLessThanOrEqual(10)
    expect(kept.every((v) => v.page_id === pageId && v.note_id === noteId)).toBe(true)
    const olderDays = kept.filter((v) => t - Date.parse(v.created_at) > 24 * H).map((v) => v.created_at.slice(0, 10))
    expect(new Set(olderDays).size).toBe(olderDays.length)
    expect(await pageVersionsFor(store, other.ok ? other.value : "")).toEqual([])
  }, 30_000)

  it("restoring a version while another device draws offline converges, and the offline strokes survive", async () => {
    const server = new FakeSyncServer()
    const a = device(server, "a")
    const b = device(server, "b")
    const { pageId } = await createNotebook(a.store)
    const pa = openPageDoc(a.store, pageId)
    await pa.ready
    const k1 = addStroke(pa.doc, penStroke(0, 0))
    addItem(pa.doc, { t: "text", x: 0, y: 0, w: 1, h: 1, z: "V", text: "v1" })
    await pa.saved()
    const v = await snapshotPage(a.store, pageId, pa.doc, "manual")
    // After the version: erase k1, add k2.
    eraseStrokes(pa.doc, [k1.ok ? k1.value : ""])
    const k2 = addStroke(pa.doc, penStroke(100, 0))
    await pa.saved()
    await a.engine.syncNow()
    await b.engine.syncNow()

    // b draws offline while a restores the version.
    const pb = openPageDoc(b.store, pageId)
    await pb.ready
    const offline = addStroke(pb.doc, penStroke(500, 500))
    await pb.saved()
    await restorePageVersion(a.store, pageId, pa.doc, (await a.db.note_versions.get(v!))!)
    await pa.saved()
    await a.engine.syncNow()
    await b.engine.syncNow()
    await a.engine.syncNow()

    const ma = pageRenderModel(await loadDoc(a.store, pageId))
    const mb = pageRenderModel(await loadDoc(b.store, pageId))
    expect(ma).toEqual(mb)
    const keys = ma.strokes.map((s) => s.key)
    expect(keys).toContain(k1.ok ? k1.value : "") // restored
    expect(keys).not.toContain(k2.ok ? k2.value : "") // not in the version
    expect(keys).toContain(offline.ok ? offline.value : "") // b's offline stroke survives
    expect(ma.items.map((i) => i.text)).toEqual(["v1"])
    expect((await pageVersionsFor(a.store, pageId)).map((x) => x.reason)).toContain("restore")
    pa.close()
    pb.close()
  })
})

describe("search and export of notebooks", () => {
  it("indexes page titles and derived text under the notebook, pointing at the page", async () => {
    const a = device(new FakeSyncServer(), "a")
    const { noteId, pageId } = await createNotebook(a.store, { title: "Biology" })
    const p2 = await addPage(a.store, noteId)
    const page2 = p2.ok ? p2.value : ""
    const doc = new Y.Doc()
    addItem(doc, { t: "text", x: 0, y: 0, w: 1, h: 1, z: "V", text: "chloroplast diagram" })
    await refreshPageSearchText(a.store, page2, doc)
    expect(await refreshPageSearchText(a.store, page2, doc)).toBe(false) // unchanged: no write
    await setPageTitle(a.store, pageId, "Cells")
    const index = new SearchIndex()
    index.load(await buildSearchDocs(a.db))
    const hit = index.search("chloroplast")[0]
    expect(hit).toMatchObject({ kind: "note", id: noteId, title: "Biology", pageId: page2 })
    expect(hit?.snippet).toContain("chloroplast diagram")
    expect(index.search("cells")[0]?.pageId).toBe(pageId)
    // A trashed page drops out of the index.
    await a.store.remove("note_pages", page2)
    index.load(await buildSearchDocs(a.db))
    expect(index.search("chloroplast")).toEqual([])
  })

  it("the export carries each page's raw doc state", async () => {
    const a = device(new FakeSyncServer(), "a")
    const { noteId, pageId } = await createNotebook(a.store)
    const open = openPageDoc(a.store, pageId)
    await open.ready
    const k = addStroke(open.doc, penStroke(3, 4))
    await open.saved()
    open.close()
    const out = await buildExport(a.store)
    expect(out.note_bodies.map((n) => n.note_id)).not.toContain(noteId)
    const entry = out.page_docs.find((p) => p.page_id === pageId)!
    expect(entry).toMatchObject({ note_id: noteId, locked: false })
    const doc = new Y.Doc()
    Y.applyUpdate(doc, Uint8Array.from(atob(entry.state!), (c) => c.charCodeAt(0)))
    expect(pageRenderModel(doc).strokes.map((s) => s.key)).toEqual([k.ok ? k.value : ""])
  })
})
