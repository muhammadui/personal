import { newId } from "@personal/core"
import { afterEach, describe, expect, it } from "vitest"
import { SyncEngine } from "../sync/engine"
import { FakeSyncServer } from "../sync/fake-server"
import { addNote } from "./actions"
import { PersonalDb, deleteLocalData, type Stored } from "./db"
import {
  addFolder,
  allFolders,
  buildFolderTree,
  deleteFolder,
  folderNoteCounts,
  folderPath,
  moveFolder,
  moveNoteToFolder,
  notesInFolder,
  renameFolder,
  restoreFolder,
} from "./folders"
import { trash } from "./queries"
import { Store } from "./store"

const cleanup: (() => Promise<void>)[] = []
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

const names = (nodes: { folder: Stored<"folders">; depth: number }[]) => nodes.map((n) => `${"-".repeat(n.depth)}${n.folder.name}`)

describe("folders", () => {
  it("creates, renames and nests folders, and builds the tree in order", async () => {
    const { store, db } = device(new FakeSyncServer(), "solo")
    const work = await addFolder(store, "  Work ")
    const meetings = await addFolder(store, "Meetings", { parentId: work, colour: "brand-lavender" })
    const ideas = await addFolder(store, "Ideas")
    await renameFolder(store, ideas, "Side projects")
    expect(names(buildFolderTree(await allFolders(db)))).toEqual(["Work", "-Meetings", "Side projects"])
    expect((await db.folders.get(meetings))?.colour).toBe("brand-lavender")
    expect(folderPath(await allFolders(db), meetings).map((f) => f.name)).toEqual(["Work", "Meetings"])
    expect(await store.pendingCount()).toBe(4) // every write went through the outbox
  })

  it("refuses an empty name", async () => {
    const { store } = device(new FakeSyncServer(), "solo")
    await expect(addFolder(store, "   ")).rejects.toThrow(RangeError)
  })

  it("moves a folder, but never into itself or its own subfolder", async () => {
    const { store, db } = device(new FakeSyncServer(), "solo")
    const a = await addFolder(store, "A")
    const b = await addFolder(store, "B", { parentId: a })
    const c = await addFolder(store, "C")
    expect(await moveFolder(store, a, b)).toBe(false)
    expect(await moveFolder(store, a, a)).toBe(false)
    expect(await moveFolder(store, c, b)).toBe(true)
    expect(names(buildFolderTree(await allFolders(db)))).toEqual(["A", "-B", "--C"])
    expect(await moveFolder(store, c, null)).toBe(true)
    expect(names(buildFolderTree(await allFolders(db)))).toEqual(["A", "-B", "C"])
  })

  it("moves notes into folders and filters and counts them with subfolders", async () => {
    const { store, db } = device(new FakeSyncServer(), "solo")
    const work = await addFolder(store, "Work")
    const meetings = await addFolder(store, "Meetings", { parentId: work })
    const n1 = await addNote(store)
    const n2 = await addNote(store)
    const n3 = await addNote(store)
    await moveNoteToFolder(store, n1, work)
    await moveNoteToFolder(store, n2, meetings)
    expect((await notesInFolder(db, work)).map((n) => n.id).sort()).toEqual([n1, n2].sort())
    expect((await notesInFolder(db, meetings)).map((n) => n.id)).toEqual([n2])
    const counts = await folderNoteCounts(db)
    expect(counts.get(work)).toBe(2)
    expect(counts.get(meetings)).toBe(1)
    await moveNoteToFolder(store, n2, null)
    expect((await notesInFolder(db, work)).map((n) => n.id)).toEqual([n1])
    expect((await db.notes.get(n3))?.folder_id).toBeNull()
  })

  it("deleting a folder trashes its subfolders and notes; restoring brings them back", async () => {
    const { store, db } = device(new FakeSyncServer(), "solo")
    const work = await addFolder(store, "Work")
    const meetings = await addFolder(store, "Meetings", { parentId: work })
    const other = await addFolder(store, "Other")
    const n1 = await addNote(store, work)
    const n2 = await addNote(store, meetings)
    const keep = await addNote(store, other)
    // A note deleted earlier on its own stays in Trash when the folder comes back.
    const old = await addNote(store, work)
    await db.notes.update(old, { deleted_at: new Date(Date.now() - 60_000).toISOString() })

    await deleteFolder(store, work)
    const t = await trash(db)
    expect(t.folders.map((f) => f.id).sort()).toEqual([work, meetings].sort())
    expect(t.notes.map((n) => n.id).sort()).toEqual([n1, n2, old].sort())
    expect((await db.notes.get(keep))?.deleted_at).toBeFalsy()
    expect(names(buildFolderTree(await allFolders(db)))).toEqual(["Other"])

    await restoreFolder(store, work)
    expect(names(buildFolderTree(await allFolders(db)))).toEqual(["Work", "-Meetings", "Other"])
    expect((await db.notes.get(n1))?.deleted_at).toBeNull()
    expect((await db.notes.get(n2))?.deleted_at).toBeNull()
    expect((await db.notes.get(old))?.deleted_at).toBeTruthy()
    expect((await notesInFolder(db, work)).map((n) => n.id).sort()).toEqual([n1, n2].sort())
  })

  it("a folder whose parent is in Trash shows at the top level", async () => {
    const { store, db } = device(new FakeSyncServer(), "solo")
    const work = await addFolder(store, "Work")
    const meetings = await addFolder(store, "Meetings", { parentId: work })
    await store.remove("folders", work) // e.g. deleted on its own by another device
    expect(names(buildFolderTree(await allFolders(db)))).toEqual(["Meetings"])
    expect(folderPath(await allFolders(db), meetings).map((f) => f.name)).toEqual(["Meetings"])
  })

  it("folder deletes and moves sync between two offline devices and converge", async () => {
    const server = new FakeSyncServer()
    const laptop = device(server, "laptop")
    const phone = device(server, "phone")
    const work = await addFolder(laptop.store, "Work")
    const n1 = await addNote(laptop.store, work)
    await laptop.engine.syncNow()
    await phone.engine.syncNow()

    server.offline = true
    await deleteFolder(laptop.store, work)
    // Meanwhile the phone writes a new note into the folder and renames it.
    const n2 = await addNote(phone.store, work)
    await renameFolder(phone.store, work, "Office")
    server.offline = false
    await laptop.engine.syncNow()
    await phone.engine.syncNow()
    await laptop.engine.syncNow()

    for (const d of [laptop, phone]) {
      const folder = await d.db.folders.get(work)
      expect(folder?.deleted_at).toBeTruthy() // the edit never undeletes
      expect(folder?.name).toBe("Office")
      expect((await d.db.notes.get(n1))?.deleted_at).toBeTruthy()
      // The phone's new note is not lost: it shows in no folder.
      expect((await d.db.notes.get(n2))?.deleted_at).toBeFalsy()
      expect(await notesInFolder(d.db, work)).toEqual([])
    }

    await restoreFolder(phone.store, work)
    await phone.engine.syncNow()
    await laptop.engine.syncNow()
    for (const d of [laptop, phone]) {
      expect((await d.db.folders.get(work))?.deleted_at).toBeNull()
      expect((await notesInFolder(d.db, work)).map((n) => n.id).sort()).toEqual([n1, n2].sort())
    }
  })

  it("two devices moving folders into each other offline still show both, the same way", async () => {
    const server = new FakeSyncServer()
    const laptop = device(server, "laptop")
    const phone = device(server, "phone")
    const a = await addFolder(laptop.store, "A")
    const b = await addFolder(laptop.store, "B")
    await laptop.engine.syncNow()
    await phone.engine.syncNow()

    server.offline = true
    expect(await moveFolder(laptop.store, a, b)).toBe(true)
    expect(await moveFolder(phone.store, b, a)).toBe(true)
    server.offline = false
    await laptop.engine.syncNow()
    await phone.engine.syncNow()
    await laptop.engine.syncNow()

    const trees = await Promise.all([laptop, phone].map(async (d) => names(buildFolderTree(await allFolders(d.db)))))
    expect(trees[0]).toEqual(trees[1])
    expect(trees[0]?.map((n) => n.replace(/^-+/, "")).sort()).toEqual(["A", "B"])
  })
})
