import { newId, serializeHlc, SYNCED_TABLES, type RecordState, type SyncedTable } from "@personal/core"
import { afterEach, describe, expect, it } from "vitest"
import { PersonalDb, deleteLocalData } from "../data/db"
import { isOpenableNote, WEB_NOTE_KINDS } from "../data/note-kind"
import { openUserStore } from "../data/open-store"
import { Store } from "../data/store"
import { SyncEngine } from "./engine"
import { FakeSyncServer } from "./fake-server"

const cleanup: (() => Promise<void> | void)[] = []
afterEach(async () => {
  for (const c of cleanup.splice(0)) await c()
})

const iso = "2026-11-03T10:00:00.000Z"
let wall = Date.now() - 60_000
const stamp = () => serializeHlc({ wall: ++wall, counter: 0, deviceId: "newbuild" })

/** Put a row on the fake server as if a newer build had pushed it (any table name). */
function serverRow(server: FakeSyncServer, table: string, id: string, data: Record<string, unknown>) {
  const h = stamp()
  const key = `${table}:${id}`
  const prev = server.records.get(key)?.state
  const state: RecordState = {
    data: { ...(prev?.data ?? {}), ...data },
    fieldHlc: { ...(prev?.fieldHlc ?? {}), ...Object.fromEntries(Object.keys(data).map((k) => [k, h])) },
  }
  server.records.set(key, { table: table as SyncedTable, id, state, v: ++server.version })
}

const noteData = (title: string, extra: Record<string, unknown> = {}) => ({
  created_at: iso,
  updated_at: iso,
  title,
  pinned: false,
  favourite: false,
  locked: false,
  ...extra,
})
const taskData = (title: string) => ({
  created_at: iso,
  updated_at: iso,
  title,
  due_has_time: false,
  priority: "none",
  status: "open",
  flagged: false,
  sort_order: 1,
})

/** An "older build": it does not know `note_versions` or `note_pages` yet. */
const OLD_BUILD_TABLES = new Set<string>(SYNCED_TABLES.filter((t) => t !== "note_versions" && t !== "note_pages"))
/** A table that no build knows today (a future version's), to show kept rows stay kept. */
const FUTURE_TABLE = "stickers_v9"

function oldDevice(server: FakeSyncServer) {
  const userId = newId()
  const db = new PersonalDb(userId)
  const store = new Store(db, "olddev", Date.now, OLD_BUILD_TABLES)
  const engine = new SyncEngine(store, { fetch: server.fetch, openSocket: () => null, random: () => 1, debounceMs: 0 })
  cleanup.push(async () => {
    engine.stop()
    db.close()
    await deleteLocalData(userId)
  })
  return { userId, db, store, engine }
}

describe("forward compatibility (unknown tables and note kinds)", () => {
  it("a pull with a note_pages row and a notebook note does not break sync; later pulls apply; replay after upgrade", async () => {
    const server = new FakeSyncServer()
    const notebookId = newId()
    const pageId = newId()
    const versionId = newId()
    const taskId = newId()
    serverRow(server, "notes", notebookId, noteData("Sketches", { kind: "notebook" }))
    serverRow(server, "note_pages", pageId, { created_at: iso, updated_at: iso, note_id: notebookId, rank: "a0" })
    serverRow(server, "note_versions", versionId, { created_at: iso, updated_at: iso, note_id: notebookId, snapshot: "", reason: "manual" })
    serverRow(server, "tasks", taskId, taskData("Buy paper"))
    const futureId = newId()
    serverRow(server, FUTURE_TABLE, futureId, { created_at: iso, updated_at: iso, name: "star" })

    const a = oldDevice(server)
    await a.engine.syncNow()
    expect(a.engine.getStatus().lastError).toBeNull()
    expect(await a.store.cursor()).toBe(server.version)

    // The notebook note is stored with its unknown field, and shows as not openable.
    const note = await a.db.notes.get(notebookId)
    expect(note?.title).toBe("Sketches")
    expect((note as Record<string, unknown> | undefined)?.kind).toBe("notebook")
    expect(isOpenableNote(note!)).toBe(false)
    expect(await a.db.tasks.get(taskId)).toBeDefined()
    // Unknown tables are kept device-only.
    expect((await a.db.unknown_records.toArray()).map((r) => r.table).sort()).toEqual(["note_pages", "note_versions", FUTURE_TABLE])
    expect(await a.db.note_versions.get(versionId)).toBeUndefined()

    // Later pulls still apply, including updates to a kept row, and the cursor keeps moving.
    const task2 = newId()
    serverRow(server, "tasks", task2, taskData("Sharpen pencils"))
    serverRow(server, "note_pages", pageId, { rank: "a1" })
    await a.engine.syncNow()
    expect(a.engine.getStatus().lastError).toBeNull()
    expect(await a.db.tasks.get(task2)).toBeDefined()
    expect(await a.store.cursor()).toBe(server.version)
    const page = await a.db.unknown_records.get(["note_pages", pageId])
    expect(page?.data).toMatchObject({ note_id: notebookId, rank: "a1" })
    expect(page?.serverVersion).toBe(server.version)

    // Local writes still sync after the unknown rows arrived.
    await a.store.update("tasks", taskId, { title: "Buy more paper" })
    await a.engine.syncNow()
    expect(await a.store.pendingCount()).toBe(0)
    expect(server.records.get(`tasks:${taskId}`)?.state.data.title).toBe("Buy more paper")

    // "Upgrade": reopen the same database with this build, which knows note_versions and note_pages.
    a.engine.stop()
    a.db.close()
    const upgraded = await openUserStore(a.userId)
    cleanup.push(() => upgraded.db.close())
    const version = await upgraded.db.note_versions.get(versionId)
    expect(version).toMatchObject({ note_id: notebookId, reason: "manual" })
    expect(Object.keys(version!._hlc).sort()).toEqual(["created_at", "note_id", "reason", "snapshot", "updated_at"])
    expect(await upgraded.db.note_pages.get(pageId)).toMatchObject({ note_id: notebookId, rank: "a1" })
    // Still-unknown tables stay kept; replayed rows are gone from the side table.
    expect((await upgraded.db.unknown_records.toArray()).map((r) => r.table)).toEqual([FUTURE_TABLE])
    expect(await upgraded.replayUnknownRecords()).toBe(0)
  })

  it("replay merges per field with what the device already has (newer local field wins)", async () => {
    const server = new FakeSyncServer()
    const a = oldDevice(server)
    const id = newId()
    serverRow(server, "note_versions", id, { created_at: iso, updated_at: iso, note_id: newId(), snapshot: "old", reason: "manual" })
    await a.engine.syncNow()
    expect(await a.db.unknown_records.count()).toBe(1)

    // A newer write to the same record reached the local table directly (e.g. after an upgrade).
    const newer = serializeHlc({ wall: Date.now() + 1000, counter: 0, deviceId: "z" })
    await a.db.note_versions.put({ id, snapshot: "new", _hlc: { snapshot: newer } } as never)
    const upgraded = new Store(a.db, "olddev")
    expect(await upgraded.replayUnknownRecords()).toBe(1)
    const row = await a.db.note_versions.get(id)
    expect(row?.snapshot).toBe("new")
    expect(row?.reason).toBe("manual")
    expect(await a.db.unknown_records.count()).toBe(0)
  })

  it("by default only text notes (kind absent or 'text') open (the phone app, until its canvas lands)", () => {
    expect(isOpenableNote({ title: "x" })).toBe(true)
    expect(isOpenableNote({ kind: "text" })).toBe(true)
    expect(isOpenableNote({ kind: null })).toBe(true)
    expect(isOpenableNote({ kind: "notebook" })).toBe(false)
    expect(isOpenableNote({ kind: 3 })).toBe(false)
  })

  it("the web app also opens notebooks and whiteboards, but not kinds from a newer build", () => {
    expect(isOpenableNote({ kind: "notebook" }, WEB_NOTE_KINDS)).toBe(true)
    expect(isOpenableNote({ kind: "whiteboard" }, WEB_NOTE_KINDS)).toBe(true)
    expect(isOpenableNote({ title: "x" }, WEB_NOTE_KINDS)).toBe(true)
    expect(isOpenableNote({ kind: "mindmap" }, WEB_NOTE_KINDS)).toBe(false)
    expect(isOpenableNote({ kind: 3 }, WEB_NOTE_KINDS)).toBe(false)
  })
})
