import { PersonalDb, Store, deleteLocalData, type DatabaseAdapter } from "@personal/client"
import { newId } from "@personal/core"
import Dexie from "dexie"

/**
 * Start-up safety check (docs/plans/storage-spike.md, condition 1).
 *
 * On a phone, the rule "a record and its outbox entry are saved in one transaction" (CLAUDE.md
 * rule 2) depends on how our code is compiled: with Hermes' native async functions Dexie loses
 * the transaction after the first `await` and the two writes land separately. The Babel config
 * fixes that today; this check catches a future build that silently breaks it. The app runs it
 * before the store is used and refuses to write if it fails.
 */

export type SelfTestResult = {
  ok: boolean
  /** One line per check, for the log. */
  details: string[]
  ms: number
}

export type SelfTestOptions = {
  database: DatabaseAdapter
  /** What to await inside the transaction. Default: a read in that transaction. */
  pause?: (db: PersonalDb) => Promise<unknown>
  /** The write that must be all-or-nothing. Default: `Store.create` of a task (the shared code path). */
  write?: (store: Store, id: string) => Promise<unknown>
  now?: () => number
}

const task = {
  list_id: null,
  title: "Self-test",
  due_has_time: false,
  priority: "none" as const,
  status: "open" as const,
  flagged: false,
  sort_order: 0,
}

const SELF_TEST_USER = "self-test"

class CheckFailed extends Error {}

function assert(cond: unknown, message: string): asserts cond {
  if (!cond) throw new CheckFailed(message)
}

function describe(e: unknown): string {
  if (e instanceof CheckFailed) return e.message
  return e instanceof Error ? `${e.name}: ${e.message}` : String(e)
}

export async function runStorageSelfTest(options: SelfTestOptions): Promise<SelfTestResult> {
  const now = options.now ?? (() => Date.now())
  const pause = options.pause ?? ((db: PersonalDb) => db.tasks.get("self-test-missing"))
  const write = options.write ?? ((store: Store, id: string) => store.create("tasks", task, id))
  const started = now()
  const details: string[] = []
  let ok = true

  const check = async (name: string, fn: () => Promise<string>) => {
    try {
      details.push(`pass: ${name} (${await fn()})`)
    } catch (e) {
      ok = false
      details.push(`FAIL: ${name} (${describe(e)})`)
    }
  }

  // A throwaway database, so a failure never touches the user's data.
  await deleteLocalData(SELF_TEST_USER, options.database).catch(() => undefined)
  const db = new PersonalDb(SELF_TEST_USER, options.database)
  const store = new Store(db, "selftest")
  try {
    await check("the transaction is still current after an await", async () => {
      const seen: string[] = []
      const id = newId()
      const boom = new Error("self-test rollback")
      try {
        await db.transaction("rw", db.tasks, async () => {
          const trans = Dexie.currentTransaction
          seen.push(trans ? "start: in transaction" : "start: none")
          await pause(db)
          seen.push(Dexie.currentTransaction === trans ? "after 1 await: same" : "after 1 await: lost")
          await pause(db)
          await Promise.resolve()
          seen.push(Dexie.currentTransaction === trans ? "after 3 awaits: same" : "after 3 awaits: lost")
          // A write after the awaits must belong to this transaction, so the throw undoes it.
          await db.tasks.put({ ...task, id, created_at: "", updated_at: "", _hlc: {} } as never)
          throw boom
        })
      } catch (e) {
        if (e !== boom) throw new CheckFailed(`${describe(e)}; ${seen.join(", ")}`)
      }
      assert(seen[0] === "start: in transaction" && !seen.some((s) => s.endsWith("lost")), seen.join(", "))
      assert((await db.tasks.get(id)) === undefined, `a write after an await was not undone; ${seen.join(", ")}`)
      return seen.join(", ")
    })

    await check("a write saves the record and its outbox entry together", async () => {
      const id = newId()
      await write(store, id)
      const row = await db.tasks.get(id)
      const outbox = (await db.outbox.toArray()).filter((e) => e.mutation.recordId === id)
      assert(row !== undefined, "record missing")
      assert(outbox.length === 1, `expected 1 outbox entry, found ${outbox.length}`)
      return "record and one outbox entry"
    })

    await check("a failing write leaves neither record nor outbox entry", async () => {
      const id = newId()
      const failure = new Error("self-test: outbox refused")
      const refuse = () => {
        throw failure
      }
      const before = await db.outbox.count()
      db.outbox.hook("creating", refuse)
      let rejected = false
      try {
        await write(store, id)
      } catch (e) {
        rejected = e === failure || (e instanceof Error && e.message === failure.message)
      } finally {
        db.outbox.hook("creating").unsubscribe(refuse)
      }
      assert(rejected, "the write did not fail")
      assert((await db.tasks.get(id)) === undefined, "record was kept")
      assert((await db.outbox.count()) === before, "outbox entry was kept")
      return "both rolled back"
    })
  } catch (e) {
    ok = false
    details.push(`FAIL: self-test could not run (${describe(e)})`)
  } finally {
    db.close()
    await deleteLocalData(SELF_TEST_USER, options.database).catch(() => undefined)
  }

  return { ok, details, ms: Math.round(now() - started) }
}
