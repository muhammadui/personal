import { beforeAll, describe, expect, it } from "vitest"
import type { default as DexieType, liveQuery as liveQueryType } from "dexie"
import { nodeSqliteOpener } from "../../scripts/node-sqlite.mjs"
import type { PersonalDb as PersonalDbType } from "../spike/db"
import type { Store as StoreType } from "../spike/store"

// The same stack the phone uses (SQLite -> WebSQL -> indexeddbshim -> Dexie), with node:sqlite
// standing in for expo-sqlite. Dexie must load after indexedDB exists, hence the dynamic imports.
type Mods = {
  Dexie: typeof DexieType
  liveQuery: typeof liveQueryType
  PersonalDb: typeof PersonalDbType
  Store: typeof StoreType
  newId: () => string
}
let m: Mods

beforeAll(async () => {
  const g = globalThis as Record<string, unknown>
  g.self ??= globalThis // indexeddbshim's browser build reads `self` when it loads
  const { installIndexedDb } = await import("./indexeddb")
  installIndexedDb(globalThis, nodeSqliteOpener())
  const dexie = await import("dexie")
  const db = await import("../spike/db")
  const store = await import("../spike/store")
  const core = await import("@personal/core")
  m = { Dexie: dexie.default, liveQuery: dexie.liveQuery, PersonalDb: db.PersonalDb, Store: store.Store, newId: core.newId }
})

const task = {
  list_id: null,
  title: "Pay bill",
  due_has_time: false,
  priority: "none" as const,
  status: "open" as const,
  flagged: false,
  sort_order: 1,
}

// 30 s per test: these run real SQLite and can be slow while other packages run their property tests in parallel.
describe("IndexedDB on SQLite (phone storage stack)", { timeout: 30_000 }, () => {
  it("uses the shim, not a built-in IndexedDB", () => {
    expect((globalThis as { shimIndexedDB?: unknown }).shimIndexedDB).toBeDefined()
    expect(m.Dexie.dependencies.indexedDB).toBe((globalThis as { indexedDB?: unknown }).indexedDB)
  })

  it("writes the record and one outbox mutation together", async () => {
    const store = new m.Store(new m.PersonalDb(m.newId()), "device1")
    const id = await store.create("tasks", task)
    const row = await store.db.tasks.get(id)
    const outbox = await store.db.outbox.toArray()
    expect(row?.title).toBe("Pay bill")
    expect(outbox).toHaveLength(1)
    expect(outbox[0]!.mutation.hlc).toBe(row!._hlc.title)
    store.db.close()
  })

  it("a failed write leaves neither the record nor an outbox entry", async () => {
    const store = new m.Store(new m.PersonalDb(m.newId()), "device1")
    const id = m.newId()
    store.db.outbox.hook("creating", () => {
      throw new Error("disk full")
    })
    await expect(store.create("tasks", task, id)).rejects.toThrow("disk full")
    expect(await store.db.tasks.get(id)).toBeUndefined()
    expect(await store.db.outbox.count()).toBe(0)
    store.db.close()
  })

  it("an error after completed writes rolls them back", async () => {
    const db = new m.PersonalDb(m.newId())
    const id = m.newId()
    await expect(
      db.transaction("rw", db.notifications, db.outbox, async () => {
        await db.notifications.put({ id, _hlc: {} } as never)
        await db.outbox.add({ mutation: { id: m.newId(), table: "notifications", recordId: id, op: "upsert", fields: {}, hlc: "h" }, created_at: 0, attempts: 0 })
        throw new Error("boom")
      }),
    ).rejects.toThrow("boom")
    expect(await db.notifications.get(id)).toBeUndefined()
    expect(await db.outbox.count()).toBe(0)
    db.close()
  })

  it("stores and reads a Uint8Array", async () => {
    const store = new m.Store(new m.PersonalDb(m.newId()), "device1")
    const bytes = new Uint8Array([0, 1, 2, 255, 0, 7])
    await store.writeDocUpdate("note-1", bytes)
    const [row] = await store.db.doc_updates.where("note_id").equals("note-1").toArray()
    expect(row?.update).toBeInstanceOf(Uint8Array)
    expect([...row!.update]).toEqual([...bytes])
    store.db.close()
  })

  it("liveQuery re-runs after a write", async () => {
    const store = new m.Store(new m.PersonalDb(m.newId()), "device1")
    const listId = m.newId()
    const seen: number[] = []
    const sub = m.liveQuery(() => store.db.tasks.where("list_id").equals(listId).count()).subscribe((v) => seen.push(v))
    await expect.poll(() => seen.length).toBeGreaterThan(0)
    await store.create("tasks", { ...task, list_id: listId })
    await expect.poll(() => seen.at(-1)).toBe(1)
    sub.unsubscribe()
    store.db.close()
  })

  it("an indexed query returns every match, past the cursor's preload size", async () => {
    const db = new m.PersonalDb(m.newId())
    const listId = m.newId()
    const rows = Array.from({ length: 1000 }, (_, i) => ({
      id: m.newId(),
      ...task,
      list_id: i % 4 === 0 ? listId : null,
      _hlc: {},
    }))
    await db.tasks.bulkPut(rows as never)
    expect(await db.tasks.where("list_id").equals(listId).count()).toBe(250)
    expect(await db.tasks.where("list_id").equals(listId).toArray()).toHaveLength(250)
    expect(await db.tasks.toArray()).toHaveLength(1000)
    db.close()
  })

  it("data is still there after closing and reopening the database", async () => {
    const userId = m.newId()
    const first = new m.Store(new m.PersonalDb(userId), "device1")
    const id = await first.create("tasks", task)
    first.db.close()
    const again = new m.PersonalDb(userId)
    expect((await again.tasks.get(id))?.title).toBe("Pay bill")
    expect(await again.outbox.count()).toBe(1)
    again.close()
  })
})
