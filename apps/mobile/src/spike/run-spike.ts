import { newId } from "@personal/core"
import Dexie, { liveQuery } from "dexie"
import { PersonalDb, deleteLocalData, type Stored } from "./db"
import { Store } from "./store"

/** N-A1 storage spike: does the real Dexie data layer work on React Native? */

export type Check = { name: string; ok: boolean; detail: string }
export type Timing = { name: string; ms: number; perSecond?: number }
export type SpikeReport = { checks: Check[]; timings: Timing[]; persistence: Check; engine: string }

const N = 5000
const PERSIST_USER = "spike-persist"

const baseTask = {
  title: "Pay bill",
  due_has_time: false,
  priority: "none" as const,
  status: "open" as const,
  flagged: false,
  sort_order: 1,
}

function taskRow(i: number, listId: string): Stored<"tasks"> {
  const iso = new Date(1_800_000_000_000 + i * 1000).toISOString()
  return {
    id: newId(),
    ...baseTask,
    title: `Task ${i}`,
    list_id: i % 10 === 0 ? listId : null,
    sort_order: i,
    due_at: iso,
    created_at: iso,
    updated_at: iso,
    _hlc: { title: `000001800000000-${String(i).padStart(5, "0")}-dev` },
  } as unknown as Stored<"tasks">
}

const now = () => (typeof performance !== "undefined" ? performance.now() : Date.now())

/** Times one step. A step that throws is recorded as a failed check instead of stopping the run. */
async function time<T>(r: { timings: Timing[]; checks: Check[] }, name: string, fn: () => Promise<T>, count?: number): Promise<T | undefined> {
  const start = now()
  try {
    const result = await fn()
    const ms = Math.round((now() - start) * 10) / 10
    r.timings.push(count ? { name, ms, perSecond: Math.round((count / ms) * 1000) } : { name, ms })
    return result
  } catch (e) {
    r.checks.push({ name: `timing: ${name}`, ok: false, detail: e instanceof Error ? `${e.name}: ${e.message}` : String(e) })
    return undefined
  }
}

async function check(checks: Check[], name: string, fn: () => Promise<string>): Promise<void> {
  try {
    checks.push({ name, ok: true, detail: await fn() })
  } catch (e) {
    checks.push({ name, ok: false, detail: e instanceof Error ? `${e.name}: ${e.message}` : String(e) })
  }
}

function assert(cond: unknown, message: string): asserts cond {
  if (!cond) throw new Error(message)
}

/**
 * Reopen check. Each launch reads what the previous launch left, then writes a fresh marker
 * (a record, an outbox entry and a Uint8Array), so killing and reopening the app shows
 * whether data survived.
 */
export async function persistenceCheck(): Promise<Check> {
  const name = "data survives killing and reopening the app"
  try {
    const store = new Store(new PersonalDb(PERSIST_USER), "devicepersist")
    const db = store.db
    const marker = (await db.sync_state.get("last_sync_at"))?.value as { launch: number; taskId: string; docId: string } | undefined
    let detail: string
    if (!marker) {
      detail = "first launch: nothing stored yet; marker written"
    } else {
      const task = await db.tasks.get(marker.taskId)
      const doc = await db.doc_updates.get(marker.docId)
      const outbox = await db.outbox.count()
      const bytesOk = doc?.update instanceof Uint8Array && doc.update.length === 4 && doc.update[3] === marker.launch % 256
      assert(task?.title === `Launch ${marker.launch}`, `task from launch ${marker.launch} missing`)
      assert(bytesOk, "Uint8Array from the previous launch missing or changed")
      detail = `found launch ${marker.launch}'s task, outbox (${outbox} entries) and bytes`
    }
    const launch = (marker?.launch ?? 0) + 1
    const taskId = await store.create("tasks", { ...baseTask, list_id: null, title: `Launch ${launch}` })
    const docId = newId()
    await db.doc_updates.add({ id: docId, note_id: "n", update: new Uint8Array([1, 2, 3, launch % 256]), synced: 0, created_at: Date.now() })
    await db.sync_state.put({ key: "last_sync_at", value: { launch, taskId, docId } })
    db.close()
    return { name, ok: true, detail: `${detail}; this is launch ${launch}` }
  } catch (e) {
    return { name, ok: false, detail: e instanceof Error ? `${e.name}: ${e.message}` : String(e) }
  }
}

export async function runSpike(): Promise<SpikeReport> {
  const checks: Check[] = []
  const timings: Timing[] = []
  const r = { checks, timings }
  const persistence = await persistenceCheck()

  const userId = `spike-${newId()}`
  const store = new Store(new PersonalDb(userId), "device1")
  const db = store.db

  try {
    await check(checks, "open the real PersonalDb schema", async () => {
      await db.open()
      return `version ${db.verno}, ${db.tables.length} tables`
    })

    await check(checks, "the transaction is still current after an await (Dexie zone)", async () => {
      const seen: string[] = []
      const scope = async () => {
        const trans = Dexie.currentTransaction
        seen.push(`start:${trans ? "tx" : "none"}`)
        await db.tasks.get("missing")
        seen.push(`after 1 await:${Dexie.currentTransaction === trans ? "same" : "lost"}`)
        await db.tasks.get("missing")
        await Promise.resolve()
        seen.push(`after 3 awaits:${Dexie.currentTransaction === trans ? "same" : "lost"}`)
        await db.tasks.get("missing")
      }
      const kind = (scope as { constructor: { name: string } }).constructor.name
      try {
        await db.transaction("rw", db.tasks, scope)
      } catch (e) {
        throw new Error(`${e instanceof Error ? e.name : String(e)}; ${seen.join(", ")}; scope is ${kind}`, { cause: e })
      }
      assert(!seen.some((x) => x.endsWith("lost")), `${seen.join(", ")}; scope is ${kind}`)
      return `${seen.join(", ")}; scope is ${kind}`
    })

    await check(checks, "Store.create writes record + outbox in one transaction", async () => {
      const id = await store.create("tasks", { ...baseTask, list_id: null })
      const row = await db.tasks.get(id)
      const outbox = await db.outbox.toArray()
      assert(row?.title === "Pay bill", "record missing")
      assert(outbox.length === 1 && outbox[0]?.mutation.recordId === id, "outbox entry missing")
      assert(outbox[0]?.mutation.hlc === row._hlc.title, "HLC mismatch")
      await db.outbox.clear()
      return "record, HLC map and one outbox mutation"
    })

    await check(checks, "a failed outbox insert leaves neither record nor outbox entry", async () => {
      const id = newId()
      const failing = () => {
        throw new Error("disk full")
      }
      db.outbox.hook("creating", failing)
      let threw = false
      try {
        await store.create("tasks", { ...baseTask, list_id: null }, id)
      } catch (e) {
        threw = e instanceof Error && e.message === "disk full"
      } finally {
        db.outbox.hook("creating").unsubscribe(failing)
      }
      assert(threw, "write did not reject with the hook's error")
      assert((await db.tasks.get(id)) === undefined, "record was kept")
      assert((await db.outbox.count()) === 0, "outbox entry was kept")
      return "rolled back"
    })

    await check(checks, "an error after a completed put rolls the put back", async () => {
      const id = newId()
      let threw = false
      try {
        await db.transaction("rw", db.tasks, db.outbox, async () => {
          await db.tasks.put({ ...taskRow(1, "x"), id })
          await db.outbox.add({ mutation: { id: newId(), table: "tasks", recordId: id, op: "upsert", fields: {}, hlc: "h" }, created_at: 0, attempts: 0 })
          assert((await db.tasks.get(id)) !== undefined, "put not visible inside the transaction")
          throw new Error("boom")
        })
      } catch (e) {
        threw = e instanceof Error && e.message === "boom"
      }
      assert(threw, "transaction did not reject")
      assert((await db.tasks.get(id)) === undefined, "record survived the rollback")
      assert((await db.outbox.count()) === 0, "outbox entry survived the rollback")
      return "both writes undone"
    })

    await check(checks, "Uint8Array round-trips (Store.writeDocUpdate)", async () => {
      const bytes = new Uint8Array(1024)
      for (let i = 0; i < bytes.length; i++) bytes[i] = (i * 37) % 256
      bytes[0] = 0
      await store.writeDocUpdate("note-1", bytes)
      const [row] = await db.doc_updates.where("note_id").equals("note-1").toArray()
      const [out] = await db.doc_outbox.toArray()
      assert(row?.update instanceof Uint8Array, `read back as ${Object.prototype.toString.call(row?.update)}`)
      assert(row.update.length === 1024 && row.update.every((b, i) => b === bytes[i]), "bytes changed")
      assert(out?.update instanceof Uint8Array && out.update.length === 1024, "doc outbox bytes wrong")
      return "1,024 bytes including zeros, same type and content"
    })

    await check(checks, "liveQuery re-runs after a write", async () => {
      const seen: number[] = []
      const listId = newId()
      const sub = liveQuery(() => db.tasks.where("list_id").equals(listId).count()).subscribe({
        next: (v) => seen.push(v),
        error: () => undefined,
      })
      try {
        const deadline = Date.now() + 5000
        while (seen.length === 0 && Date.now() < deadline) await new Promise((r) => setTimeout(r, 10))
        const t0 = now()
        await store.create("tasks", { ...baseTask, list_id: listId })
        while (!seen.includes(1) && Date.now() < deadline) await new Promise((r) => setTimeout(r, 5))
        assert(seen.includes(1), `values seen: ${JSON.stringify(seen)}`)
        return `values ${JSON.stringify(seen)}; update arrived ${Math.round(now() - t0)} ms after the write started`
      } finally {
        sub.unsubscribe()
      }
    })

    // Timings with 5,000 records.
    const listId = newId()
    const rows = Array.from({ length: N }, (_, i) => taskRow(i, listId))
    await time(r, `bulkPut ${N} tasks (one transaction)`, () => db.tasks.bulkPut(rows), N)
    await time(r, `read all ${N}+ tasks (toArray)`, () => db.tasks.toArray(), N)
    const ids = rows.map((r) => r.id)
    const got = await time(r, `bulkGet ${N} tasks by id`, () => db.tasks.bulkGet(ids), N)
    await check(checks, "bulkGet returns every task", async () => {
      assert(got?.every(Boolean), "missing rows")
      return `${got?.length} rows`
    })
    const inList = await time(r, "where('list_id').equals(x) (500 matches)", () => db.tasks.where("list_id").equals(listId).toArray())
    await check(checks, "indexed query returns the right rows", async () => {
      assert(inList?.length === N / 10, `got ${inList?.length}`)
      return `${inList.length} rows`
    })
    const count = await time(r, "tasks.count()", () => db.tasks.count())
    await check(checks, "count is right", async () => {
      assert(count !== undefined && count >= N, `got ${count}`)
      return `${count}`
    })
    await time(r, "200 single gets (one transaction each)", async () => {
      for (const id of ids.slice(0, 200)) await db.tasks.get(id)
    }, 200)
    await time(r, "200 Store.update writes (record + outbox, one transaction each)", async () => {
      for (const id of ids.slice(0, 200)) await store.update("tasks", id, { title: "Renamed" })
    }, 200)
    await time(r, "orderBy('due_at') first 50 (index cursor)", () => db.tasks.orderBy("due_at").limit(50).toArray())
  } finally {
    db.close()
    await deleteLocalData(userId).catch(() => undefined)
  }

  return { checks, timings, persistence, engine: describeEngine() }
}

function describeEngine(): string {
  const g = globalThis as { HermesInternal?: unknown }
  return `${g.HermesInternal ? "Hermes" : "JS engine (not Hermes)"}, Dexie ${Dexie.semVer}`
}
