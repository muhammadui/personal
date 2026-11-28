import { beforeAll, describe, expect, it } from "vitest"
import type { DatabaseAdapter, Store } from "@personal/client"
import { nodeSqliteOpener } from "../../scripts/node-sqlite.mjs"
import type { runStorageSelfTest as RunType } from "./self-test"

// Runs on the phone's own storage stack (SQLite -> WebSQL -> indexeddbshim -> Dexie), with
// node:sqlite in place of expo-sqlite. Dexie must load after indexedDB exists.
let run: typeof RunType
let database: DatabaseAdapter

beforeAll(async () => {
  const g = globalThis as Record<string, unknown>
  g.self ??= globalThis
  const { installIndexedDb } = await import("./indexeddb")
  installIndexedDb(globalThis, nodeSqliteOpener())
  const { phoneDatabase } = await import("./phone-database")
  database = phoneDatabase()
  run = (await import("./self-test")).runStorageSelfTest
})

describe("start-up storage self-test", () => {
  it("passes on a correct build", async () => {
    const result = await run({ database })
    expect(result.details).toHaveLength(3)
    expect(result.details.every((d) => d.startsWith("pass:")), result.details.join("\n")).toBe(true)
    expect(result.ok).toBe(true)
  })

  it("fails when code after an await runs outside the transaction", async () => {
    // A timer is not followed by Dexie's zone, the same way Hermes' native await was not.
    const result = await run({ database, pause: () => new Promise((resolve) => setTimeout(resolve, 0)) })
    expect(result.ok).toBe(false)
    expect(result.details[0]).toMatch(/^FAIL: the transaction is still current after an await/)
  })

  it("fails when the record and the outbox entry are written separately", async () => {
    // What Store.write does when its awaits escape the transaction: two separate writes.
    const split = async (store: Store, id: string) => {
      await store.db.tasks.put({ id, title: "x", _hlc: {} } as never)
      await store.db.outbox.add({ mutation: { id, table: "tasks", recordId: id, op: "upsert", fields: {}, hlc: "h" }, created_at: 0, attempts: 0 })
    }
    const result = await run({ database, write: split })
    expect(result.ok).toBe(false)
    expect(result.details[1]).toMatch(/^pass: a write saves the record/)
    expect(result.details[2]).toBe("FAIL: a failing write leaves neither record nor outbox entry (record was kept)")
  })

  it("fails when a write is silently dropped", async () => {
    const result = await run({ database, write: async () => undefined })
    expect(result.ok).toBe(false)
    expect(result.details[1]).toBe("FAIL: a write saves the record and its outbox entry together (record missing)")
  })

  it("leaves no self-test database behind", async () => {
    await run({ database })
    const names = await (database.indexedDB as unknown as { databases(): Promise<{ name: string }[]> }).databases()
    expect(names.map((d) => d.name)).not.toContain("personal-self-test")
  })
})
