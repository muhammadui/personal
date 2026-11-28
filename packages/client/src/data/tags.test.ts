import { newId } from "@personal/core"
import { afterEach, describe, expect, it } from "vitest"
import { SyncEngine } from "../sync/engine"
import { FakeSyncServer } from "../sync/fake-server"
import { addNote, addTask } from "./actions"
import { PersonalDb, deleteLocalData } from "./db"
import { buildSearchDocs } from "./search"
import { Store } from "./store"
import {
  addTag,
  allTags,
  deleteTag,
  normaliseTagName,
  notesWithTag,
  openTasksWithTag,
  renameTag,
  tagNote,
  tagTask,
  tagUseCounts,
  tagsByTask,
  tagsForNote,
  tagsForTask,
  untagNote,
  untagTask,
} from "./tags"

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

async function syncAll(...devices: { engine: SyncEngine }[]) {
  for (const d of devices) await d.engine.syncNow()
  for (const d of devices) await d.engine.syncNow()
}

const tagNames = async (db: PersonalDb, noteId: string) => (await tagsForNote(db, noteId)).map((t) => t.name)

describe("tags", () => {
  it("cleans tag names", () => {
    expect(normaliseTagName("  #Family trip ")).toBe("Family-trip")
    expect(normaliseTagName("##")).toBe("")
  })

  it("creating a tag with an existing name reuses it", async () => {
    const { store, db } = device(new FakeSyncServer(), "solo")
    const a = await addTag(store, "Work")
    const b = await addTag(store, "#work")
    expect(b).toBe(a)
    expect((await allTags(db)).map((t) => t.name)).toEqual(["Work"])
    await expect(addTag(store, " # ")).rejects.toThrow(RangeError)
  })

  it("tags and untags notes and tasks, once each", async () => {
    const { store, db } = device(new FakeSyncServer(), "solo")
    const note = await addNote(store)
    const task = await addTask(store, { title: "Buy rice" })
    const family = await addTag(store, "family")
    const sync = await addTag(store, "sync")
    await tagNote(store, note, family)
    await tagNote(store, note, family) // no duplicate row
    await tagNote(store, note, sync)
    await tagTask(store, task, family)
    expect(await tagNames(db, note)).toEqual(["family", "sync"])
    expect((await db.note_tags.toArray()).length).toBe(2)
    expect((await tagsForTask(db, task)).map((t) => t.name)).toEqual(["family"])
    expect((await notesWithTag(db, family)).map((n) => n.id)).toEqual([note])
    expect((await openTasksWithTag(db, family)).map((t) => t.id)).toEqual([task])
    expect((await tagUseCounts(db)).get(family)).toEqual({ notes: 1, tasks: 1 })

    await untagNote(store, note, family)
    await untagTask(store, task, family)
    expect(await tagNames(db, note)).toEqual(["sync"])
    expect(await tagsForTask(db, task)).toEqual([])
    expect(await notesWithTag(db, family)).toEqual([])
    // Untagging is a tombstone, never a hard delete.
    expect((await db.note_tags.toArray()).filter((l) => l.deleted_at)).toHaveLength(1)
  })

  it("search finds notes by tag", async () => {
    const { store, db } = device(new FakeSyncServer(), "solo")
    const note = await addNote(store)
    await tagNote(store, note, await addTag(store, "recipes"))
    const docs = await buildSearchDocs(db)
    expect(docs.find((d) => d.id === note)?.tags).toBe("recipes")
  })

  it("renames a tag, and deleting it removes it from every note and task", async () => {
    const { store, db } = device(new FakeSyncServer(), "solo")
    const note = await addNote(store)
    const task = await addTask(store, { title: "Plan" })
    const t = await addTag(store, "planing")
    await tagNote(store, note, t)
    await tagTask(store, task, t)
    await renameTag(store, t, "planning")
    expect(await tagNames(db, note)).toEqual(["planning"])
    await deleteTag(store, t)
    expect(await allTags(db)).toEqual([])
    expect(await tagNames(db, note)).toEqual([])
    expect((await tagsByTask(db)).size).toBe(0)
    expect((await db.tags.get(t))?.deleted_at).toBeTruthy()
  })

  it("a tag removed on one device and the note retagged on another converge", async () => {
    const server = new FakeSyncServer()
    const laptop = device(server, "laptop")
    const phone = device(server, "phone")
    const note = await addNote(laptop.store)
    const work = await addTag(laptop.store, "work")
    const ideas = await addTag(laptop.store, "ideas")
    await tagNote(laptop.store, note, work)
    await syncAll(laptop, phone)
    expect(await tagNames(phone.db, note)).toEqual(["work"])

    server.offline = true
    // Laptop removes #work. Phone removes it too and tags the note again, and adds #ideas.
    await untagNote(laptop.store, note, work)
    await untagNote(phone.store, note, work)
    await tagNote(phone.store, note, work)
    await tagNote(phone.store, note, ideas)
    server.offline = false
    await syncAll(laptop, phone)

    // The retag is a new link the laptop never saw, so it survives the laptop's removal.
    expect(await tagNames(laptop.db, note)).toEqual(["ideas", "work"])
    expect(await tagNames(phone.db, note)).toEqual(["ideas", "work"])
    const rows = async (db: PersonalDb) => (await db.note_tags.toArray()).map(({ _hlc: _, ...r }) => r).sort((a, b) => a.id.localeCompare(b.id))
    expect(await rows(laptop.db)).toEqual(await rows(phone.db))
  })

  it("a tag deleted on one device while another tags a note with it converges to deleted", async () => {
    const server = new FakeSyncServer()
    const laptop = device(server, "laptop")
    const phone = device(server, "phone")
    const note = await addNote(laptop.store)
    const task = await addTask(laptop.store, { title: "Call" })
    const t = await addTag(laptop.store, "errands")
    await tagTask(laptop.store, task, t)
    await syncAll(laptop, phone)

    server.offline = true
    await deleteTag(laptop.store, t)
    await tagNote(phone.store, note, t)
    server.offline = false
    await syncAll(laptop, phone)

    for (const d of [laptop, phone]) {
      expect(await allTags(d.db)).toEqual([])
      expect(await tagNames(d.db, note)).toEqual([])
      expect(await tagsForTask(d.db, task)).toEqual([])
    }
  })

  it("the same tag created on two offline devices shows once, on every item", async () => {
    const server = new FakeSyncServer()
    const laptop = device(server, "laptop")
    const phone = device(server, "phone")
    const note = await addNote(laptop.store)
    await syncAll(laptop, phone)

    server.offline = true
    await tagNote(laptop.store, note, await addTag(laptop.store, "Travel"))
    await tagNote(phone.store, note, await addTag(phone.store, "travel"))
    server.offline = false
    await syncAll(laptop, phone)

    for (const d of [laptop, phone]) {
      const tags = await allTags(d.db)
      expect(tags).toHaveLength(1)
      expect(await tagsForNote(d.db, note)).toEqual(tags)
      expect((await notesWithTag(d.db, tags[0]!.id)).map((n) => n.id)).toEqual([note])
    }
    // Untagging on one device removes both links.
    const shown = (await allTags(phone.db))[0]!
    await untagNote(phone.store, note, shown.id)
    await syncAll(phone, laptop)
    expect(await tagNames(laptop.db, note)).toEqual([])
  })
})
