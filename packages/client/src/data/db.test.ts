import { newId } from "@personal/core"
import Dexie from "dexie"
import { IDBFactory, IDBKeyRange } from "fake-indexeddb"
import { describe, expect, it } from "vitest"
import { PersonalDb, deleteLocalData } from "./db"
import { openUserStore } from "./open-store"

async function databaseNames(factory: IDBFactory | typeof indexedDB): Promise<string[]> {
  return (await factory.databases()).map((d) => d.name ?? "")
}

describe("database adapter", () => {
  it("stores data in the IndexedDB implementation it is given, not the global one", async () => {
    const factory = new IDBFactory()
    const userId = newId()
    const store = await openUserStore(userId, { indexedDB: factory, IDBKeyRange })
    await store.create("lists", { name: "Home", colour: null, sort_order: 1, is_inbox: false })

    expect(await databaseNames(factory)).toContain(`personal-${userId}`)
    expect(await databaseNames(indexedDB)).not.toContain(`personal-${userId}`)

    store.db.close()
    await deleteLocalData(userId, { indexedDB: factory, IDBKeyRange })
    expect(await databaseNames(factory)).not.toContain(`personal-${userId}`)
  })

  it("keeps one device id per database across restarts", async () => {
    const factory = new IDBFactory()
    const userId = newId()
    const first = await openUserStore(userId, { indexedDB: factory, IDBKeyRange })
    first.db.close()
    const second = await openUserStore(userId, { indexedDB: factory, IDBKeyRange })
    expect(second.deviceId).toBe(first.deviceId)
    expect(second.deviceId.length).toBeGreaterThan(0)
    second.db.close()
  })

  it("upgrades a version 1 database in place: data kept, unknown_records added", async () => {
    const factory = new IDBFactory()
    const userId = newId()
    const v1 = new Dexie(`personal-${userId}`, { indexedDB: factory, IDBKeyRange })
    // The schema exactly as version 1 shipped it.
    v1.version(1).stores({
      settings: "id",
      folders: "id, parent_id",
      notes: "id, folder_id, updated_at",
      note_versions: "id, note_id",
      lists: "id, sort_order",
      tasks: "id, list_id, due_at, status, parent_id, series_id",
      tags: "id, name",
      note_tags: "id, tag_id, note_id",
      task_tags: "id, tag_id, task_id",
      attachments: "id, note_id",
      reminders: "id, target_id, fire_at",
      reminder_occurrences: "id, reminder_id",
      notifications: "id, created_at",
      outbox: "++seq",
      doc_updates: "id, note_id, synced",
      doc_outbox: "++seq, id, note_id",
      sync_state: "key",
    })
    await v1.table("lists").put({ id: "l1", name: "Home", _hlc: {} })
    await v1.table("sync_state").put({ key: "cursor", value: 42 })
    v1.close()

    const store = await openUserStore(userId, { indexedDB: factory, IDBKeyRange })
    expect(store.db.verno).toBe(3)
    expect((await store.db.lists.get("l1"))?.name).toBe("Home")
    expect(await store.cursor()).toBe(42)
    expect(await store.db.unknown_records.count()).toBe(0)
    store.db.close()
  })

  it("upgrades a version 2 database to 3: note_pages and page_cache added, kept note_pages rows replayed", async () => {
    const factory = new IDBFactory()
    const userId = newId()
    // Versions 1 and 2 exactly as the step-0 build declared them.
    const old = new Dexie(`personal-${userId}`, { indexedDB: factory, IDBKeyRange })
    old.version(1).stores({
      settings: "id",
      folders: "id, parent_id",
      notes: "id, folder_id, updated_at",
      note_versions: "id, note_id",
      lists: "id, sort_order",
      tasks: "id, list_id, due_at, status, parent_id, series_id",
      tags: "id, name",
      note_tags: "id, tag_id, note_id",
      task_tags: "id, tag_id, task_id",
      attachments: "id, note_id",
      reminders: "id, target_id, fire_at",
      reminder_occurrences: "id, reminder_id",
      notifications: "id, created_at",
      outbox: "++seq",
      doc_updates: "id, note_id, synced",
      doc_outbox: "++seq, id, note_id",
      sync_state: "key",
    })
    old.version(2).stores({ unknown_records: "[table+id], table" })
    const pageId = newId()
    const noteId = newId()
    const h = "000001793667275-00000-dev1"
    await old.table("unknown_records").put({
      table: "note_pages",
      id: pageId,
      data: { note_id: noteId, rank: "V", paper: "lined", bookmarked: true },
      fieldHlc: { note_id: h, rank: h, paper: h, bookmarked: h },
      serverVersion: 7,
    })
    old.close()

    const store = await openUserStore(userId, { indexedDB: factory, IDBKeyRange })
    expect(store.db.verno).toBe(3)
    expect(await store.db.note_pages.get(pageId)).toMatchObject({ note_id: noteId, rank: "V", bookmarked: true })
    expect(await store.db.unknown_records.count()).toBe(0)
    expect(await store.db.page_cache.count()).toBe(0)
    store.db.close()
  })

  it("falls back to the global IndexedDB when no adapter is given", async () => {
    const userId = newId()
    const db = new PersonalDb(userId)
    await db.open()
    expect(await databaseNames(indexedDB)).toContain(`personal-${userId}`)
    db.close()
    await deleteLocalData(userId)
    expect(await databaseNames(indexedDB)).not.toContain(`personal-${userId}`)
  })
})
