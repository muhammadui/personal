import { newId } from "@personal/core"
import { afterEach, describe, expect, it } from "vitest"
import { docPlainText, openNoteDoc } from "../sync/note-docs"
import { addList, addStandaloneReminder, addTask, setReminder } from "./actions"
import { PersonalDb, deleteLocalData } from "./db"
import { activeReminderFor, inboxId } from "./queries"
import {
  deleteTask,
  moveTaskToToday,
  quickAddNote,
  quickAddTask,
  restoreTrashItem,
  saveTaskDue,
  setTaskRepeat,
  startOfTodayIso,
} from "./screen-actions"
import {
  listsWithCounts,
  recordsForHits,
  reminderTargets,
  standaloneReminders,
  todayOverview,
  trashItems,
  unsyncedIds,
} from "./screen-queries"
import { Store } from "./store"
import { deleteList } from "./list-actions"
import { addPage, createNotebook, deletePage } from "../notebook/notebook"

const cleanup: (() => Promise<void>)[] = []
afterEach(async () => {
  for (const c of cleanup.splice(0)) await c()
})

function device() {
  const dbName = newId()
  const db = new PersonalDb(dbName)
  const store = new Store(db, "phone")
  cleanup.push(async () => {
    db.close()
    await deleteLocalData(dbName)
  })
  return { db, store }
}

async function withInbox(store: Store) {
  return store.create("lists", { name: "Inbox", colour: null, sort_order: 0, is_inbox: true })
}

const TZ = "Africa/Lagos" // UTC+1
// Tuesday 3 Nov 2026, 10:00 in Lagos.
const NOW = new Date("2026-11-03T09:00:00Z")

describe("startOfTodayIso", () => {
  it("is local midnight as a UTC instant", () => {
    expect(startOfTodayIso(NOW, TZ)).toBe("2026-11-02T23:00:00.000Z")
  })
})

describe("quickAddTask", () => {
  it("parses the date and time from the text and files the task in the Inbox", async () => {
    const { store, db } = device()
    const inbox = await withInbox(store)
    const res = await quickAddTask(store, { text: "Call mum tomorrow 6pm", listId: null, dueTodayByDefault: false, rule: null, priority: "high", reminder: "15", now: NOW, timeZone: TZ })
    const task = await db.tasks.get(res!.id)
    expect(task).toMatchObject({ title: "Call mum", list_id: inbox, due_at: "2026-11-04T17:00:00.000Z", due_has_time: true, priority: "high" })
    expect(res!.fireAt).toBe("2026-11-04T16:45:00.000Z")
    expect((await activeReminderFor(db, res!.id))?.fire_at).toBe("2026-11-04T16:45:00.000Z")
  })

  it("gives an undated task today when asked, and never sets a reminder without a time", async () => {
    const { store, db } = device()
    await withInbox(store)
    const res = await quickAddTask(store, { text: "Water plants", listId: null, dueTodayByDefault: true, rule: null, priority: "none", reminder: "at", now: NOW, timeZone: TZ })
    expect(await db.tasks.get(res!.id)).toMatchObject({ due_at: "2026-11-02T23:00:00.000Z", due_has_time: false })
    expect(res!.fireAt).toBeNull()
    expect(await db.reminders.count()).toBe(0)
  })

  it("dates a repeating task today, adds to the given list, and ignores empty text", async () => {
    const { store, db } = device()
    await withInbox(store)
    const list = await addList(store, "Home")
    expect(await quickAddTask(store, { text: "   ", listId: list, dueTodayByDefault: false, rule: null, priority: "none", reminder: "none", now: NOW, timeZone: TZ })).toBeNull()
    const res = await quickAddTask(store, { text: "Bins", listId: list, dueTodayByDefault: false, rule: "FREQ=WEEKLY", priority: "none", reminder: "none", now: NOW, timeZone: TZ })
    expect(await db.tasks.get(res!.id)).toMatchObject({ list_id: list, recurrence_rule: "FREQ=WEEKLY", due_at: "2026-11-02T23:00:00.000Z" })
  })

  it("writes the task and its outbox entry together", async () => {
    const { store, db } = device()
    await withInbox(store)
    const res = await quickAddTask(store, { text: "Pay rent", listId: null, dueTodayByDefault: false, rule: null, priority: "none", reminder: "none", now: NOW, timeZone: TZ })
    expect(await unsyncedIds(db)).toContain(res!.id)
  })
})

describe("quickAddNote", () => {
  it("puts the text in the note body and the first line in the title", async () => {
    const { store, db } = device()
    const id = await quickAddNote(store, "Shopping\nRice\nBeans")
    expect(await db.notes.get(id)).toMatchObject({ title: "Shopping", plain_text: "Shopping\nRice\nBeans" })
    // Let the doc update reach the log, then read it back.
    await new Promise((r) => setTimeout(r, 20))
    const handle = openNoteDoc(store, id)
    await handle.ready
    expect(docPlainText(handle.doc)).toContain("Shopping")
    handle.close()
  })

  it("makes an empty note when nothing was typed", async () => {
    const { store, db } = device()
    const id = await quickAddNote(store, "  ")
    expect(await db.notes.get(id)).toMatchObject({ title: "", plain_text: "" })
    expect(await db.doc_updates.count()).toBe(0)
  })
})

describe("task changes", () => {
  it("saveTaskDue sets, moves and clears the task's one reminder", async () => {
    const { store, db } = device()
    const id = await addTask(store, { title: "Dentist" })
    let task = (await db.tasks.get(id))!
    const fireAt = await saveTaskDue(store, task, { dueAt: "2026-11-05T09:00:00.000Z", hasTime: true, reminder: "60" }, TZ)
    expect(fireAt).toBe("2026-11-05T08:00:00.000Z")
    task = (await db.tasks.get(id))!
    expect(task).toMatchObject({ due_at: "2026-11-05T09:00:00.000Z", due_has_time: true })
    await saveTaskDue(store, task, { dueAt: "2026-11-05T09:00:00.000Z", hasTime: true, reminder: "at" }, TZ)
    expect((await db.reminders.toArray()).filter((r) => r.status === "scheduled")).toHaveLength(1)
    expect(await saveTaskDue(store, task, { dueAt: null, hasTime: false, reminder: "none" }, TZ)).toBeNull()
    expect(await activeReminderFor(db, id)).toBeUndefined()
    expect(await db.tasks.get(id)).toMatchObject({ due_at: null })
  })

  it("setTaskRepeat dates an undated task today", async () => {
    const { store, db } = device()
    const id = await addTask(store, { title: "Stretch" })
    await setTaskRepeat(store, (await db.tasks.get(id))!, "FREQ=DAILY", NOW, TZ)
    expect(await db.tasks.get(id)).toMatchObject({ recurrence_rule: "FREQ=DAILY", due_at: "2026-11-02T23:00:00.000Z", due_has_time: false })
    await setTaskRepeat(store, (await db.tasks.get(id))!, null, NOW, TZ)
    expect(await db.tasks.get(id)).toMatchObject({ recurrence_rule: null, due_at: "2026-11-02T23:00:00.000Z" })
  })

  it("moveTaskToToday keeps the time of day", async () => {
    const { store, db } = device()
    const id = await addTask(store, { title: "Call bank", dueAt: "2026-11-01T15:30:00.000Z", dueHasTime: true })
    await moveTaskToToday(store, (await db.tasks.get(id))!, NOW, TZ)
    expect((await db.tasks.get(id))?.due_at).toBe("2026-11-03T15:30:00.000Z")
  })

  it("deleteTask cancels the reminder and puts the task in Trash; restore brings it back", async () => {
    const { store, db } = device()
    const id = await addTask(store, { title: "Old task" })
    await setReminder(store, { type: "task", id, title: "Old task" }, "2026-11-05T09:00:00.000Z", TZ)
    await deleteTask(store, (await db.tasks.get(id))!)
    expect(await activeReminderFor(db, id)).toBeUndefined()
    expect((await trashItems(db)).map((i) => i.id)).toEqual([id])
    await restoreTrashItem(store, { id, kind: "task" })
    expect((await db.tasks.get(id))?.deleted_at).toBeFalsy()
  })

  it("a deleted notebook page shows in Trash as 'Page N of <notebook>' and restores", async () => {
    const { store, db } = device()
    const { noteId, pageId } = await createNotebook(store, { title: "Biology" })
    const second = await addPage(store, noteId)
    if (!second.ok) throw new Error(second.message)
    await deletePage(store, second.value)
    expect(await trashItems(db)).toMatchObject([{ id: second.value, kind: "page", title: "Page 2 of Biology" }])
    await restoreTrashItem(store, { id: second.value, kind: "page" })
    expect((await db.note_pages.get(second.value))?.deleted_at).toBeFalsy()
    // Pages of a notebook that is itself in Trash come back with the notebook, so they are not listed.
    await deletePage(store, pageId)
    await store.remove("notes", noteId)
    expect((await trashItems(db)).map((i) => i.kind)).toEqual(["note"])
  })
})

describe("screen queries", () => {
  it("todayOverview splits overdue, today and done, and counts the week ahead", async () => {
    const { store, db } = device()
    const late = await addTask(store, { title: "Late", dueAt: "2026-11-01T10:00:00.000Z", dueHasTime: true })
    const now1 = await addTask(store, { title: "Now", dueAt: "2026-11-03T15:00:00.000Z", dueHasTime: true })
    await addTask(store, { title: "Friday", dueAt: "2026-11-06T10:00:00.000Z", dueHasTime: true })
    await addTask(store, { title: "Far", dueAt: "2026-12-20T10:00:00.000Z", dueHasTime: true })
    const done = await addTask(store, { title: "Done", dueAt: "2026-11-03T08:00:00.000Z", dueHasTime: true })
    await store.update("tasks", done, { status: "done", completed_at: "2026-11-03T08:30:00.000Z" })
    await setReminder(store, { type: "task", id: now1, title: "Now" }, "2026-11-03T14:45:00.000Z", TZ)
    await setReminder(store, { type: "task", id: late, title: "Late" }, "2026-11-03T08:00:00.000Z", TZ) // already past
    const o = await todayOverview(db, NOW, TZ)
    expect(o.overdue.map((t) => t.title)).toEqual(["Late"])
    expect(o.today.map((t) => t.title)).toEqual(["Now"])
    expect(o.doneToday.map((t) => t.title)).toEqual(["Done"])
    expect(o.upcomingWeek).toBe(1)
    expect(o.reminders.map((r) => r.fire_at)).toEqual(["2026-11-03T14:45:00.000Z"])
    expect(o.hasAnything).toBe(true)
    expect((await reminderTargets(db)).get(now1)).toBe("2026-11-03T14:45:00.000Z")
  })

  it("listsWithCounts counts open top-level tasks, with undated-list tasks in the Inbox", async () => {
    const { store, db } = device()
    const inbox = await withInbox(store)
    const home = await addList(store, "Home")
    await addTask(store, { title: "a", listId: null })
    const parent = await addTask(store, { title: "b", listId: home })
    await addTask(store, { title: "sub", listId: home, parentId: parent })
    const rows = await listsWithCounts(db)
    expect(rows.map((l) => [l.id, l.openCount])).toEqual([
      [inbox, 1],
      [home, 1],
    ])
    expect(await inboxId(db)).toBe(inbox)
  })

  it("standaloneReminders lists scheduled standalone ones, soonest first; trash holds deleted lists", async () => {
    const { store, db } = device()
    await addStandaloneReminder(store, { title: "Later", fireAt: "2026-11-09T09:00:00.000Z", timeZone: TZ })
    await addStandaloneReminder(store, { title: "Sooner", fireAt: "2026-11-04T09:00:00.000Z", timeZone: TZ })
    const task = await addTask(store, { title: "x" })
    await setReminder(store, { type: "task", id: task, title: "x" }, "2026-11-04T08:00:00.000Z", TZ)
    expect((await standaloneReminders(db)).map((r) => r.title)).toEqual(["Sooner", "Later"])
    const list = await addList(store, "Errands")
    await deleteList(store, list)
    expect((await trashItems(db)).find((i) => i.id === list)).toMatchObject({ kind: "list", title: "Errands" })
    await restoreTrashItem(store, { id: list, kind: "list" })
    expect((await db.lists.get(list))?.deleted_at).toBeFalsy()
  })

  it("recordsForHits fetches the notes and tasks behind search hits", async () => {
    const { store, db } = device()
    const task = await addTask(store, { title: "Sync test" })
    const res = await recordsForHits(db, [
      { kind: "task", id: task },
      { kind: "note", id: "missing" },
    ])
    expect(res.tasks.get(task)?.title).toBe("Sync test")
    expect(res.notes.size).toBe(0)
  })
})
