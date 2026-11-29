import { base64ToBytes, newId } from "@personal/core"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { setArgon2id, wasmArgon2id } from "../argon2"
import { PersonalDb, deleteLocalData } from "../data/db"
import { buildExport } from "../data/export"
import { buildSearchDocs, SearchIndex } from "../data/search"
import { Store } from "../data/store"
import { SyncEngine } from "../sync/engine"
import { FakeSyncServer } from "../sync/fake-server"
import { isEncrypted } from "../sync/note-crypto"
import { loadDoc } from "../sync/note-docs"
import { lockNote, WrongPinError } from "../sync/note-lock"
import { lockNotebook, removeNotebookLock, sweepLockedNotebook, unlockNotebook } from "./lock"
import { addPage, createNotebook, openPageDoc, setPageTitle, writePageCache } from "./notebook"
import { addItem, addStroke, pageMaps, pageRenderModel } from "./page-doc"
import { refreshPageSearchText } from "./search-text"
import { penStroke } from "./test-ink"
import { pageVersionsFor, snapshotPage } from "./versions"

const cleanup: (() => Promise<void> | void)[] = []
beforeEach(() => {
  // A fast stand-in for Argon2id (the real one is tested in note-lock tests).
  setArgon2id(async (p) => {
    const data = new TextEncoder().encode(p.password + ":" + Array.from(p.salt).join(","))
    return new Uint8Array(await crypto.subtle.digest("SHA-256", data))
  })
})
afterEach(async () => {
  setArgon2id(wasmArgon2id)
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

const SECRET = "photosynthesis secret"
const text = (b64: string) => new TextDecoder("utf-8", { fatal: false }).decode(base64ToBytes(b64))
function serverLeaks(server: FakeSyncServer, needle: string): boolean {
  return server.docs.some((d) => text(d.update).includes(needle)) || JSON.stringify([...server.records.values()]).includes(needle)
}

/** A notebook with two pages, a text box holding SECRET, a title, search text, a version and a thumbnail. */
async function seeded(server: FakeSyncServer, name = "a") {
  const d = device(server, name)
  const { noteId, pageId } = await createNotebook(d.store, { title: "Biology" })
  const p2 = await addPage(d.store, noteId)
  if (!p2.ok) throw new Error(p2.message)
  const open = openPageDoc(d.store, pageId)
  await open.ready
  addStroke(open.doc, penStroke(0, 0))
  addItem(open.doc, { t: "text", x: 0, y: 0, w: 10, h: 10, z: "V", text: SECRET })
  await open.saved()
  await setPageTitle(d.store, pageId, "Leaf " + SECRET)
  await refreshPageSearchText(d.store, pageId, open.doc)
  await snapshotPage(d.store, pageId, open.doc, "manual")
  await writePageCache(d.store, { page_id: pageId, state_hash: "h", thumb: new Uint8Array([7]), updated_at: 1 })
  open.close()
  await d.engine.syncNow()
  return { ...d, noteId, pageId, page2: p2.value }
}

describe("locked notebooks", { timeout: 60_000 }, () => {
  it("locking encrypts every page, blanks titles and search text, versions and thumbnails; the server sees only ciphertext", async () => {
    const server = new FakeSyncServer()
    const a = await seeded(server)
    expect(serverLeaks(server, SECRET)).toBe(true)

    await lockNotebook(a.store, (await a.db.notes.get(a.noteId))!, "2580")
    await a.engine.syncNow()
    expect(serverLeaks(server, SECRET)).toBe(false)
    expect(server.docs.filter((d) => d.noteId === a.pageId).every((d) => isEncrypted(base64ToBytes(d.update)))).toBe(true)
    const page = server.records.get(`note_pages:${a.pageId}`)!.state.data
    expect(page.title).toBe("")
    expect(page.search_text).toBe("")
    // Page metadata the server may see stays: order, paper, bookmarks.
    expect(page).toMatchObject({ paper: "lined", bookmarked: false })
    expect(await a.db.page_cache.count()).toBe(0)
    expect(await pageVersionsFor(a.store, a.pageId)).toEqual([])
    expect(await writePageCache(a.store, { page_id: a.pageId, state_hash: "x", thumb: new Uint8Array([1]), updated_at: 2 })).toBe(false)

    // Another device needs the PIN; with it, title and ink are back (title from the encrypted meta).
    const b = device(server, "b")
    await b.engine.syncNow()
    const note = (await b.db.notes.get(a.noteId))!
    await expect(unlockNotebook(b.store, note, "0000")).rejects.toBeInstanceOf(WrongPinError)
    const key = await unlockNotebook(b.store, note, "2580")
    const doc = await loadDoc(b.store, a.pageId, key)
    expect(pageMaps(doc).meta.get("title")).toBe("Leaf " + SECRET)
    expect(pageRenderModel(doc).items[0]?.text).toBe(SECRET)
    await expect(loadDoc(b.store, a.pageId)).rejects.toThrow()

    // Search and export never see the content of a locked notebook.
    const index = new SearchIndex()
    index.load(await buildSearchDocs(b.db))
    expect(index.search("photosynthesis")).toEqual([])
    expect(index.search("biology").map((h) => h.id)).toEqual([a.noteId])
    expect((await buildExport(b.store)).page_docs.every((p) => p.locked && p.state === null)).toBe(true)
    expect(JSON.stringify(await buildExport(b.store))).not.toContain(SECRET)
  })

  it("two devices locking the same notebook out of touch, with the same PIN, keep every page readable (Gate counterexample)", async () => {
    const server = new FakeSyncServer()
    const a = await seeded(server)
    const b = device(server, "b")
    await b.engine.syncNow()
    // a locks and pushes its encrypted pages; b has not pulled since and locks too, later.
    await lockNotebook(a.store, (await a.db.notes.get(a.noteId))!, "2580")
    await a.engine.syncNow()
    await lockNotebook(b.store, (await b.db.notes.get(a.noteId))!, "2580")
    await b.engine.syncNow() // b's lock fields have the later stamps and win
    await a.engine.syncNow()
    for (const d of [a, b]) {
      const key = await unlockNotebook(d.store, (await d.db.notes.get(a.noteId))!, "2580")
      const doc = await loadDoc(d.store, a.pageId, key)
      expect(pageRenderModel(doc).items[0]?.text).toBe(SECRET)
      await d.engine.syncNow()
    }
    expect(serverLeaks(server, SECRET)).toBe(false)
  })

  it("lockNote refuses notebooks (they need every page locked)", async () => {
    const a = device(new FakeSyncServer(), "a")
    const { noteId } = await createNotebook(a.store)
    await expect(lockNote(a.store, (await a.db.notes.get(noteId))!, "2580")).rejects.toThrow(/lockNotebook/)
  })

  it("the unlock sweep encrypts plaintext another device wrote before it knew of the lock", async () => {
    const server = new FakeSyncServer()
    const a = await seeded(server)
    const b = device(server, "b")
    await b.engine.syncNow()
    // b edits offline (plaintext: it has not seen the lock yet), and renames the page.
    const ob = openPageDoc(b.store, a.page2)
    await ob.ready
    addItem(ob.doc, { t: "text", x: 0, y: 0, w: 1, h: 1, z: "V", text: "late plaintext" })
    await ob.saved()
    ob.close()
    await setPageTitle(b.store, a.page2, "Late title")

    await lockNotebook(a.store, (await a.db.notes.get(a.noteId))!, "2580")
    await a.engine.syncNow()
    await b.engine.syncNow() // b's plaintext reaches the server after the lock
    expect(serverLeaks(server, "late plaintext")).toBe(true)

    await a.engine.syncNow()
    const key = await unlockNotebook(a.store, (await a.db.notes.get(a.noteId))!, "2580")
    await a.engine.syncNow()
    expect(serverLeaks(server, "late plaintext")).toBe(false)
    expect(serverLeaks(server, "Late title")).toBe(false)
    const doc = await loadDoc(a.store, a.page2, key)
    expect(pageRenderModel(doc).items.map((i) => i.text)).toEqual(["late plaintext"])
    expect(pageMaps(doc).meta.get("title")).toBe("Late title")
    // A second sweep has nothing to do.
    expect(await sweepLockedNotebook(a.store, a.noteId, key)).toEqual({ pagesEncrypted: 0, recordsBlanked: 0, versionsBlanked: 0, thumbnailsDeleted: 0 })
  })

  it("a lock interrupted at any step is finished by the next unlock", async () => {
    const steps = ["key-derived", "note-locked", "page-encrypted", "page-blanked", "versions-blanked", "thumbnails-deleted"]
    for (const crashAt of steps) {
      const server = new FakeSyncServer()
      const a = await seeded(server)
      const crash = (step: string) => {
        if (step.startsWith(crashAt)) throw new Error("crash")
      }
      await expect(lockNotebook(a.store, (await a.db.notes.get(a.noteId))!, "2580", crash)).rejects.toThrow("crash")
      await a.engine.syncNow()
      const note = (await a.db.notes.get(a.noteId))!
      if (!note.locked) {
        // Crashed before the lock was written: nothing changed, lock again.
        expect(crashAt).toBe("key-derived")
        await lockNotebook(a.store, note, "2580")
      } else {
        await unlockNotebook(a.store, note, "2580")
      }
      await a.engine.syncNow()
      expect(serverLeaks(server, SECRET)).toBe(false)
      expect(await a.db.page_cache.count()).toBe(0)
      for (const p of await a.db.note_pages.toArray()) expect([p.title ?? "", p.search_text ?? ""]).toEqual(["", ""])
    }
  })

  it("removing the lock decrypts every page and brings titles and search text back", async () => {
    const server = new FakeSyncServer()
    const a = await seeded(server)
    const key = await lockNotebook(a.store, (await a.db.notes.get(a.noteId))!, "2580")
    await removeNotebookLock(a.store, (await a.db.notes.get(a.noteId))!, key)
    await a.engine.syncNow()
    expect((await a.db.notes.get(a.noteId))?.locked).toBe(false)
    expect(await a.db.note_pages.get(a.pageId)).toMatchObject({ title: "Leaf " + SECRET, search_text: SECRET })
    const doc = await loadDoc(a.store, a.pageId)
    expect(pageMaps(doc).meta.has("title")).toBe(false)
    expect(server.docs.filter((d) => d.noteId === a.pageId).every((d) => !isEncrypted(base64ToBytes(d.update)))).toBe(true)
  })
})
