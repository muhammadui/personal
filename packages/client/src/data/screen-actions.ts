import { parseQuickAdd, type Task } from "@personal/core"
import * as Y from "yjs"
import { openNoteDoc } from "../sync/note-docs"
import { firstLine, fromInputValues, toInputValues } from "../view/format"
import { reminderFireAt, type DueValue, type ReminderChoice } from "../view/reminder-offset"
import { addNote, addTask, cancelReminder, setReminder } from "./actions"
import type { Stored } from "./db"
import { restoreFolder } from "./folders"
import { restoreList } from "./list-actions"
import { activeReminderFor, inboxId } from "./queries"
import type { TrashItem } from "./screen-queries"
import type { Store } from "./store"

/**
 * Multi-step changes that screens make, shared by the web app and the phone app. Each step goes
 * through Store, so every record change and its outbox entry are written together.
 */

/** Midnight today in the user's zone, as a UTC instant: the due date of a date-only task due today. */
export function startOfTodayIso(now: Date, timeZone: string): string {
  return fromInputValues(toInputValues(now.toISOString(), timeZone).date, "", timeZone)!
}

/**
 * Save a task's due date and its reminder chip. Returns the reminder time when one was set, so
 * the app can ask for notification permission; null otherwise (any old reminder is cancelled).
 */
export async function saveTaskDue(store: Store, task: Stored<"tasks">, value: DueValue, timeZone: string): Promise<string | null> {
  await store.update("tasks", task.id, { due_at: value.dueAt, due_has_time: value.hasTime })
  const fireAt = reminderFireAt(value.dueAt, value.reminder)
  if (fireAt) {
    await setReminder(store, { type: "task", id: task.id, title: task.title }, fireAt, timeZone)
    return fireAt
  }
  const existing = await activeReminderFor(store.db, task.id)
  if (existing) await cancelReminder(store, existing.id)
  return null
}

/** Change how a task repeats. A repeating task needs a date, so one without gets today. */
export async function setTaskRepeat(store: Store, task: Stored<"tasks">, rule: string | null, now: Date, timeZone: string): Promise<void> {
  if (rule && !task.due_at) {
    await store.update("tasks", task.id, { recurrence_rule: rule, due_at: startOfTodayIso(now, timeZone), due_has_time: false })
    return
  }
  await store.update("tasks", task.id, { recurrence_rule: rule })
}

/** Move an overdue task to today, keeping its time of day if it has one. */
export async function moveTaskToToday(store: Store, task: Stored<"tasks">, now: Date, timeZone: string): Promise<void> {
  if (!task.due_at) return
  const { time } = toInputValues(task.due_at, timeZone)
  const today = toInputValues(now.toISOString(), timeZone).date
  const next = fromInputValues(today, task.due_has_time ? time : "", timeZone)
  if (next) await store.update("tasks", task.id, { due_at: next })
}

/** Move a task to Trash and cancel its reminder. Undo with `store.restore("tasks", id)`. */
export async function deleteTask(store: Store, task: Stored<"tasks">): Promise<void> {
  const reminder = await activeReminderFor(store.db, task.id)
  if (reminder) await cancelReminder(store, reminder.id)
  await store.remove("tasks", task.id)
}

/** Bring something back from Trash (a list or folder brings back what was deleted with it). */
export async function restoreTrashItem(store: Store, item: Pick<TrashItem, "id" | "kind">): Promise<void> {
  if (item.kind === "list") await restoreList(store, item.id)
  else if (item.kind === "folder") await restoreFolder(store, item.id)
  else if (item.kind === "page") await store.restore("note_pages", item.id)
  else await store.restore(item.kind === "task" ? "tasks" : "notes", item.id)
}

export type QuickTaskInput = {
  /** What was typed, e.g. "Call mum tomorrow 6pm". */
  text: string
  /** The list to add to; the Inbox when null. */
  listId: string | null
  /** Give a task with no date in its text a due date of today (the Today screen). */
  dueTodayByDefault: boolean
  rule: string | null
  priority: Task["priority"]
  reminder: ReminderChoice
  now: Date
  timeZone: string
}

/**
 * Quick add a task with the shared natural-language parser. Returns the new id, its title and
 * the reminder time (null when no reminder), or null when there is nothing to add.
 */
export async function quickAddTask(store: Store, input: QuickTaskInput): Promise<{ id: string; title: string; fireAt: string | null } | null> {
  const text = input.text.trim()
  if (!text) return null
  const parsed = parseQuickAdd(text, input.now, input.timeZone)
  let { dueAt, dueHasTime } = parsed
  if (!dueAt && (input.dueTodayByDefault || input.rule)) {
    dueAt = startOfTodayIso(input.now, input.timeZone)
    dueHasTime = false
  }
  const title = parsed.title || text
  const id = await addTask(store, {
    title,
    listId: input.listId ?? (await inboxId(store.db)),
    dueAt,
    dueHasTime,
    priority: input.priority,
    recurrenceRule: input.rule,
  })
  const fireAt = dueHasTime ? reminderFireAt(dueAt, input.reminder) : null
  if (fireAt) await setReminder(store, { type: "task", id, title }, fireAt, input.timeZone)
  return { id, title, fireAt }
}

/** Quick add a note: typed text becomes its first paragraph (through the note's Y.Doc) and its title. */
export async function quickAddNote(store: Store, text: string, folderId: string | null = null): Promise<string> {
  const id = await addNote(store, folderId)
  const body = text.trim()
  if (!body) return id
  const handle = openNoteDoc(store, id)
  try {
    await handle.ready
    const paragraph = new Y.XmlElement("paragraph")
    paragraph.insert(0, [new Y.XmlText(body)])
    handle.doc.getXmlFragment("default").insert(0, [paragraph])
  } finally {
    handle.close()
  }
  await store.update("notes", id, { title: firstLine(body), plain_text: body })
  return id
}
