import { newId } from "@personal/core"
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
