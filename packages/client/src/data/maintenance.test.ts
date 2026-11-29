import { newId } from "@personal/core"
import { afterEach, describe, expect, it, vi } from "vitest"
import { addTask } from "./actions"
import { PersonalDb, deleteLocalData } from "./db"
import { purgeLocalTombstones, startMaintenance, updateWaitingNotice, waitingNoticeId, WAITING_AFTER_MS } from "./maintenance"
import { Store } from "./store"

const users: string[] = []
afterEach(async () => {
  for (const u of users.splice(0)) await deleteLocalData(u)
})

function makeStore(now: () => number) {
  const userId = newId()
  users.push(userId)
  return new Store(new PersonalDb(userId), "devA", now)
}

describe("changes waiting notice", () => {
  it("appears after 10 minutes online with unsynced changes, and clears once they sync", async () => {
    let t = Date.parse("2026-11-03T10:00:00.000Z")
    const store = makeStore(() => t)
    await addTask(store, { title: "a" })
    await updateWaitingNotice(store, true, t + 60_000)
    expect(await store.db.notifications.get(waitingNoticeId("devA"))).toBeUndefined()

    t += WAITING_AFTER_MS + 1000
    await updateWaitingNotice(store, true, t)
    expect((await store.db.notifications.get(waitingNoticeId("devA")))?.title).toBe("1 change waiting to sync")

    // Offline does not raise it (offline is expected and calm).
    await store.db.notifications.delete(waitingNoticeId("devA"))
    await updateWaitingNotice(store, false, t)
    expect(await store.db.notifications.get(waitingNoticeId("devA"))).toBeUndefined()

    await updateWaitingNotice(store, true, t)
    await store.db.outbox.clear() // pushed
    await updateWaitingNotice(store, true, t)
    expect((await store.db.notifications.get(waitingNoticeId("devA")))?.read_at).toBeTruthy()
  })
})

describe("maintenance loop", () => {
  it("checks every minute and on each sync status change, asks the environment if online, and stops cleanly", async () => {
    const store = makeStore(() => Date.now())
    let tick: () => void = () => undefined
    let statusListener: (() => void) | null = null
    const cleared: unknown[] = []
    const isOnline = vi.fn(() => true)
    const stop = startMaintenance(
      store,
      {
        subscribe: (fn) => {
          statusListener = fn
          return () => (statusListener = null)
        },
      },
      { isOnline },
      {
        setTimeout: () => null,
        clearTimeout: () => undefined,
        setInterval: (fn, ms) => {
          expect(ms).toBe(60_000)
          tick = fn
          return "minute"
        },
        clearInterval: (h) => cleared.push(h),
      },
    )
    tick()
    statusListener!()
    expect(isOnline).toHaveBeenCalledTimes(2)
    stop()
    expect(cleared).toEqual(["minute"])
    expect(statusListener).toBeNull()
    await new Promise((r) => setTimeout(r, 20)) // let the background notice checks settle
  })
})

describe("local purge", () => {
  it("removes records deleted more than 30 days ago, keeps recent Trash", async () => {
    let t = Date.parse("2026-10-01T10:00:00.000Z")
    const store = makeStore(() => t)
    const old = await addTask(store, { title: "old" })
    await store.remove("tasks", old)
    t = Date.parse("2026-10-30T10:00:00.000Z")
    const recent = await addTask(store, { title: "recent" })
    await store.remove("tasks", recent)
    const purged = await purgeLocalTombstones(store, Date.parse("2026-11-03T10:00:00.000Z"))
    expect(purged).toBe(1)
    expect(await store.db.tasks.get(old)).toBeUndefined()
    expect(await store.db.tasks.get(recent)).toBeDefined()
  })

  it("cascades like the server: a purged notebook takes its pages, page docs, thumbnails and versions", async () => {
    let t = Date.parse("2026-10-01T10:00:00.000Z")
    const store = makeStore(() => t)
    const note = (title: string) => ({ folder_id: null, title, plain_text: null, colour: null, pinned: false, favourite: false, locked: false, kind: "notebook" as const })
    const page = (noteId: string, rank: string) => ({ note_id: noteId, rank, paper: "lined" as const, bookmarked: false })
    const notebook = await store.create("notes", note("old"))
    const kept = await store.create("notes", note("kept"))
    const p1 = await store.create("note_pages", page(notebook, "V"))
    const p2 = await store.create("note_pages", page(notebook, "W"))
    const keptPage = await store.create("note_pages", page(kept, "V"))
    const oldPage = await store.create("note_pages", page(kept, "W"))
    const v1 = await store.create("note_versions", { note_id: notebook, page_id: p1, snapshot: "AA==", reason: "hourly" })
    const v2 = await store.create("note_versions", { note_id: kept, page_id: oldPage, snapshot: "AA==", reason: "hourly" })
    const v3 = await store.create("note_versions", { note_id: kept, page_id: keptPage, snapshot: "AA==", reason: "hourly" })
    for (const id of [p1, p2, keptPage, oldPage]) {
      await store.writeDocUpdate(id, new Uint8Array([1, 2, 3]))
      await store.db.page_cache.put({ page_id: id, state_hash: "h", thumb: new Uint8Array([1]), updated_at: t })
    }
    await store.remove("notes", notebook)
    await store.remove("note_pages", oldPage)
    t = Date.parse("2026-11-03T10:00:00.000Z")

    expect(await purgeLocalTombstones(store, t)).toBe(6) // notebook, oldPage, p1, p2, v1, v2
    expect((await store.db.note_pages.toArray()).map((p) => p.id)).toEqual([keptPage])
    expect((await store.db.note_versions.toArray()).map((v) => v.id)).toEqual([v3])
    expect(await store.db.note_versions.bulkGet([v1, v2])).toEqual([undefined, undefined])
    expect([...new Set((await store.db.doc_updates.toArray()).map((d) => d.note_id))]).toEqual([keptPage])
    expect((await store.db.page_cache.toArray()).map((r) => r.page_id)).toEqual([keptPage])
    expect(await store.db.notes.get(kept)).toBeDefined()
  })
})
