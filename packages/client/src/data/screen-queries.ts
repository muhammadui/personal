import { compareRanked } from "@personal/core"
import type { PersonalDb, Stored } from "./db"
import { allFolders, buildFolderTree, folderNoteCounts, type FolderNode } from "./folders"
import { endOfLocalDay, lists, notesList, openTasks, startOfLocalDay, todayTasks, trash } from "./queries"
import { allTags, tagUseCounts } from "./tags"
import { firstLine } from "../view/format"

/**
 * Selectors that whole screens read, shared by the web app and the phone app so both show the
 * same thing. Wrap them in a live query in the app.
 */

export type TodayOverview = {
  overdue: Stored<"tasks">[]
  today: Stored<"tasks">[]
  /** Top-level tasks ticked today, newest first. */
  doneToday: Stored<"tasks">[]
  /** Open tasks due in the next seven days after today. */
  upcomingWeek: number
  /** Reminders still to fire today, soonest first. */
  reminders: Stored<"reminders">[]
  /** Up to two pinned notes. */
  pinned: Stored<"notes">[]
  hasAnything: boolean
  hasNote: boolean
}

/** Everything the Today screen shows (PhoneToday / Main). */
export async function todayOverview(db: PersonalDb, now: Date, timeZone: string): Promise<TodayOverview> {
  const start = startOfLocalDay(now, timeZone).toISOString()
  const end = endOfLocalDay(now, timeZone).toISOString()
  const weekEnd = endOfLocalDay(now, timeZone, 7).toISOString()
  const nowIso = now.toISOString()
  const [{ overdue, today }, done, upcomingWeek, reminders, notes, taskCount] = await Promise.all([
    todayTasks(db, now, timeZone),
    db.tasks
      .where("status")
      .equals("done")
      .filter((t) => !t.deleted_at && !t.parent_id && Boolean(t.completed_at && t.completed_at >= start))
      .toArray(),
    db.tasks
      .where("status")
      .equals("open")
      .filter((t) => !t.deleted_at && !t.parent_id && Boolean(t.due_at && t.due_at > end && t.due_at <= weekEnd))
      .count(),
    db.reminders.filter((r) => r.status === "scheduled" && !r.deleted_at && r.fire_at >= nowIso && r.fire_at <= end).toArray(),
    notesList(db),
    db.tasks.filter((t) => !t.deleted_at).count(),
  ])
  return {
    overdue,
    today,
    doneToday: done.sort((a, b) => (b.completed_at ?? "").localeCompare(a.completed_at ?? "")),
    upcomingWeek,
    reminders: reminders.sort((a, b) => a.fire_at.localeCompare(b.fire_at)),
    pinned: notes.filter((n) => n.pinned).slice(0, 2),
    hasAnything: taskCount > 0 || notes.length > 0,
    hasNote: notes.length > 0,
  }
}

/** Item id to the fire time of its scheduled reminder, for the bell marker on rows. */
export async function reminderTargets(db: PersonalDb): Promise<Map<string, string>> {
  const active = await db.reminders.filter((r) => r.status === "scheduled" && !r.deleted_at).toArray()
  return new Map(active.map((r) => [r.target_id, r.fire_at]))
}

/** Ids of records with changes still waiting in the outbox, for "Not synced" markers. */
export async function unsyncedIds(db: PersonalDb): Promise<Set<string>> {
  const rows = await db.outbox.toArray()
  return new Set(rows.map((r) => r.mutation.recordId))
}

export type ListWithCount = Stored<"lists"> & { openCount: number }

/** Lists (Inbox first) with the number of open top-level tasks in each. */
export async function listsWithCounts(db: PersonalDb): Promise<ListWithCount[]> {
  const [all, open] = await Promise.all([lists(db), openTasks(db)])
  const counts = new Map<string, number>()
  const inbox = all.find((l) => l.is_inbox)
  for (const t of open) {
    const key = t.list_id ?? inbox?.id
    if (key) counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  return all.map((l) => ({ ...l, openCount: counts.get(l.id) ?? 0 }))
}

export type FolderRow = FolderNode & { count: number }

/** Note folders: the tree in display order with note counts (subfolders included), and the flat list. */
export async function foldersWithCounts(db: PersonalDb): Promise<{ tree: FolderRow[]; folders: Stored<"folders">[] }> {
  const [folders, counts] = await Promise.all([allFolders(db), folderNoteCounts(db)])
  return { folders, tree: buildFolderTree(folders).map((n) => ({ ...n, count: counts.get(n.folder.id) ?? 0 })) }
}

export type TagWithCount = Stored<"tags"> & { notes: number; tasks: number }

/** Every tag (one per name), with how many live notes and open tasks use it. */
export async function tagsWithCounts(db: PersonalDb): Promise<TagWithCount[]> {
  const [tags, counts] = await Promise.all([allTags(db), tagUseCounts(db)])
  return tags.map((t) => ({ ...t, notes: counts.get(t.id)?.notes ?? 0, tasks: counts.get(t.id)?.tasks ?? 0 }))
}

/** Standalone reminders that are still to come, soonest first (the Reminders screen). */
export async function standaloneReminders(db: PersonalDb): Promise<Stored<"reminders">[]> {
  const rows = await db.reminders.filter((r) => r.target_type === "standalone" && r.status === "scheduled" && !r.deleted_at).toArray()
  return rows.sort((a, b) => a.fire_at.localeCompare(b.fire_at))
}

export type TrashItem = { id: string; kind: "task" | "note" | "list" | "folder" | "page"; title: string; deletedAt: string }

/**
 * Trashed notebook pages, as "Page 4 of Biology" (the page's place among all the notebook's
 * pages, trashed ones included). Pages of a notebook that is itself in Trash come back with it.
 */
async function trashedPages(db: PersonalDb): Promise<TrashItem[]> {
  const pages = await db.note_pages.filter((p) => Boolean(p.deleted_at)).toArray()
  if (pages.length === 0) return []
  const noteIds = [...new Set(pages.map((p) => p.note_id))]
  const notes = await db.notes.bulkGet(noteIds)
  const out: TrashItem[] = []
  for (const [i, id] of noteIds.entries()) {
    const note = notes[i]
    if (!note || note.deleted_at) continue
    const all = (await db.note_pages.where("note_id").equals(id).toArray()).sort(compareRanked)
    for (const p of pages.filter((x) => x.note_id === id)) {
      out.push({ id: p.id, kind: "page", title: `Page ${all.findIndex((x) => x.id === p.id) + 1} of ${note.title || "Untitled"}`, deletedAt: p.deleted_at! })
    }
  }
  return out
}

/** Everything in Trash as one list, most recently deleted first. Subtasks come back with their parent. */
export async function trashItems(db: PersonalDb): Promise<TrashItem[]> {
  const data = await trash(db)
  return [
    ...(await trashedPages(db)),
    ...data.notes.map((n) => {
      const title = n.title || firstLine(n.plain_text ?? "") || "Untitled"
      return { id: n.id, kind: "note" as const, title: n.is_template === true ? `${title} (template)` : title, deletedAt: n.deleted_at! }
    }),
    ...data.tasks.filter((t) => !t.parent_id).map((t) => ({ id: t.id, kind: "task" as const, title: t.title || "Untitled", deletedAt: t.deleted_at! })),
    ...data.lists.map((l) => ({ id: l.id, kind: "list" as const, title: l.name, deletedAt: l.deleted_at! })),
    ...data.folders.map((f) => ({ id: f.id, kind: "folder" as const, title: f.name, deletedAt: f.deleted_at! })),
  ].sort((a, b) => b.deletedAt.localeCompare(a.deletedAt))
}

export type HitRecords = { notes: Map<string, Stored<"notes">>; tasks: Map<string, Stored<"tasks">> }

/** The notes and tasks behind search hits, for their meta lines (edited time, due date, locked). */
export async function recordsForHits(db: PersonalDb, hits: { kind: "note" | "task"; id: string }[]): Promise<HitRecords> {
  const [n, t] = await Promise.all([
    db.notes.bulkGet(hits.filter((h) => h.kind === "note").map((h) => h.id)),
    db.tasks.bulkGet(hits.filter((h) => h.kind === "task").map((h) => h.id)),
  ])
  return {
    notes: new Map(n.filter((x): x is Stored<"notes"> => Boolean(x)).map((x) => [x.id, x])),
    tasks: new Map(t.filter((x): x is Stored<"tasks"> => Boolean(x)).map((x) => [x.id, x])),
  }
}
