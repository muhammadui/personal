import type { PersonalDb, Stored } from "./db"
import type { Store } from "./store"
import { isListedNote } from "./templates"

/**
 * Tags on notes and tasks (docs/data-model.md `tags`, `note_tags`, `task_tags`). A join row has
 * its own UUIDv7 id, so tagging is "add a row" and untagging is "tombstone the rows".
 *
 * Offline devices can create the same tag twice, or tag the same item twice. Reads treat tags
 * with the same name (ignoring case) as one tag, shown under the oldest id, and ignore duplicate
 * join rows, so every device shows the same thing. Untagging removes every live row for the pair;
 * a row added on another device while offline survives, so "tag" wins over a concurrent "untag".
 */

export type TagLink = "notes" | "tasks"

const alive = <T extends { deleted_at?: string | null }>(r: T) => !r.deleted_at

/** "#Family  trip " → "Family-trip". Empty when nothing is left. */
export function normaliseTagName(name: string): string {
  return name.trim().replace(/^#+/, "").trim().replace(/\s+/g, "-").slice(0, 100)
}

const key = (name: string) => name.toLowerCase()

type TagIndex = {
  /** One tag per name, oldest id first, sorted by name. */
  tags: Stored<"tags">[]
  /** Any live tag id → the tag shown for its name. */
  shown: Map<string, Stored<"tags">>
  /** Every live tag id with the same name as `tagId` (empty when it is not live). */
  sameName: (tagId: string) => Set<string>
}

async function tagIndex(db: PersonalDb): Promise<TagIndex> {
  const live = (await db.tags.toArray()).filter(alive).sort((a, b) => a.id.localeCompare(b.id))
  const byName = new Map<string, Stored<"tags">[]>()
  for (const t of live) byName.set(key(t.name), [...(byName.get(key(t.name)) ?? []), t])
  const shown = new Map<string, Stored<"tags">>()
  for (const group of byName.values()) for (const t of group) shown.set(t.id, group[0]!)
  const tags = [...byName.values()].map((g) => g[0]!).sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }) || a.id.localeCompare(b.id))
  return {
    tags,
    shown,
    sameName: (tagId) => {
      const t = shown.get(tagId)
      return new Set(t ? (byName.get(key(t.name)) ?? []).map((x) => x.id) : [])
    },
  }
}

/** Create a tag, or return the existing one with the same name (ignoring case). */
export async function addTag(store: Store, name: string): Promise<string> {
  const clean = normaliseTagName(name)
  if (!clean) throw new RangeError("A tag needs a name")
  const existing = (await tagIndex(store.db)).tags.find((t) => key(t.name) === key(clean))
  if (existing) return existing.id
  return store.create("tags", { name: clean, colour: null })
}

export async function renameTag(store: Store, tagId: string, name: string): Promise<void> {
  const clean = normaliseTagName(name)
  if (!clean) throw new RangeError("A tag needs a name")
  for (const id of (await tagIndex(store.db)).sameName(tagId)) await store.update("tags", id, { name: clean })
}

/** Delete a tag everywhere: the tag and its links to notes and tasks are tombstoned. */
export async function deleteTag(store: Store, tagId: string): Promise<void> {
  const ids = (await tagIndex(store.db)).sameName(tagId)
  for (const l of await store.db.note_tags.toArray()) if (alive(l) && ids.has(l.tag_id)) await store.remove("note_tags", l.id)
  for (const l of await store.db.task_tags.toArray()) if (alive(l) && ids.has(l.tag_id)) await store.remove("task_tags", l.id)
  for (const id of ids) await store.remove("tags", id)
}

async function liveLinks(db: PersonalDb, link: TagLink, itemId: string): Promise<{ id: string; tag_id: string }[]> {
  if (link === "notes") return (await db.note_tags.where("note_id").equals(itemId).toArray()).filter(alive)
  return (await db.task_tags.where("task_id").equals(itemId).toArray()).filter(alive)
}

async function tagItem(store: Store, link: TagLink, itemId: string, tagId: string): Promise<void> {
  const ids = (await tagIndex(store.db)).sameName(tagId)
  if (ids.size === 0) throw new RangeError("That tag no longer exists")
  if ((await liveLinks(store.db, link, itemId)).some((l) => ids.has(l.tag_id))) return
  if (link === "notes") await store.create("note_tags", { tag_id: tagId, note_id: itemId })
  else await store.create("task_tags", { tag_id: tagId, task_id: itemId })
}

async function untagItem(store: Store, link: TagLink, itemId: string, tagId: string): Promise<void> {
  const ids = (await tagIndex(store.db)).sameName(tagId)
  ids.add(tagId)
  const table = link === "notes" ? "note_tags" : "task_tags"
  for (const l of await liveLinks(store.db, link, itemId)) if (ids.has(l.tag_id)) await store.remove(table, l.id)
}

export const tagNote = (store: Store, noteId: string, tagId: string) => tagItem(store, "notes", noteId, tagId)
export const untagNote = (store: Store, noteId: string, tagId: string) => untagItem(store, "notes", noteId, tagId)
export const tagTask = (store: Store, taskId: string, tagId: string) => tagItem(store, "tasks", taskId, tagId)
export const untagTask = (store: Store, taskId: string, tagId: string) => untagItem(store, "tasks", taskId, tagId)

/** Every tag, one per name, sorted by name. */
export async function allTags(db: PersonalDb): Promise<Stored<"tags">[]> {
  return (await tagIndex(db)).tags
}

async function tagsByItem(db: PersonalDb, link: TagLink): Promise<Map<string, Stored<"tags">[]>> {
  const index = await tagIndex(db)
  const rows: { tag_id: string; item: string; deleted_at?: string | null }[] =
    link === "notes"
      ? (await db.note_tags.toArray()).map((l) => ({ tag_id: l.tag_id, item: l.note_id, deleted_at: l.deleted_at ?? null }))
      : (await db.task_tags.toArray()).map((l) => ({ tag_id: l.tag_id, item: l.task_id, deleted_at: l.deleted_at ?? null }))
  const out = new Map<string, Stored<"tags">[]>()
  for (const l of rows) {
    const tag = !l.deleted_at ? index.shown.get(l.tag_id) : undefined
    if (!tag) continue
    const list = out.get(l.item) ?? []
    if (!list.some((t) => t.id === tag.id)) list.push(tag)
    out.set(l.item, list)
  }
  for (const list of out.values()) list.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }))
  return out
}

/** Tags of every note, by note id. */
export const tagsByNote = (db: PersonalDb) => tagsByItem(db, "notes")
/** Tags of every task, by task id. */
export const tagsByTask = (db: PersonalDb) => tagsByItem(db, "tasks")

export async function tagsForNote(db: PersonalDb, noteId: string): Promise<Stored<"tags">[]> {
  return (await tagsByNote(db)).get(noteId) ?? []
}

export async function tagsForTask(db: PersonalDb, taskId: string): Promise<Stored<"tags">[]> {
  return (await tagsByTask(db)).get(taskId) ?? []
}

/** Live notes with the tag, pinned first then newest. */
export async function notesWithTag(db: PersonalDb, tagId: string): Promise<Stored<"notes">[]> {
  const ids = (await tagIndex(db)).sameName(tagId)
  const noteIds = new Set((await db.note_tags.toArray()).filter((l) => alive(l) && ids.has(l.tag_id)).map((l) => l.note_id))
  const notes = (await db.notes.bulkGet([...noteIds])).filter((n): n is Stored<"notes"> => Boolean(n) && isListedNote(n!))
  return notes.sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updated_at.localeCompare(a.updated_at))
}

/** Open top-level tasks with the tag, by due date then order. */
export async function openTasksWithTag(db: PersonalDb, tagId: string): Promise<Stored<"tasks">[]> {
  const ids = (await tagIndex(db)).sameName(tagId)
  const taskIds = new Set((await db.task_tags.toArray()).filter((l) => alive(l) && ids.has(l.tag_id)).map((l) => l.task_id))
  const tasks = (await db.tasks.bulkGet([...taskIds])).filter((t): t is Stored<"tasks"> => Boolean(t) && alive(t!) && t!.status === "open" && !t!.parent_id)
  return tasks.sort((a, b) => (a.due_at ?? "9999").localeCompare(b.due_at ?? "9999") || a.sort_order - b.sort_order)
}

/** How many live notes and open tasks use each tag (by the shown tag id). */
export async function tagUseCounts(db: PersonalDb): Promise<Map<string, { notes: number; tasks: number }>> {
  const [byNote, byTask, notes, tasks] = await Promise.all([tagsByNote(db), tagsByTask(db), db.notes.toArray(), db.tasks.toArray()])
  const liveNotes = new Set(notes.filter(isListedNote).map((n) => n.id))
  const openTasks = new Set(tasks.filter((t) => alive(t) && t.status === "open").map((t) => t.id))
  const out = new Map<string, { notes: number; tasks: number }>()
  const bump = (tagId: string, field: "notes" | "tasks") => {
    const c = out.get(tagId) ?? { notes: 0, tasks: 0 }
    c[field]++
    out.set(tagId, c)
  }
  for (const [id, tags] of byNote) if (liveNotes.has(id)) for (const t of tags) bump(t.id, "notes")
  for (const [id, tags] of byTask) if (openTasks.has(id)) for (const t of tags) bump(t.id, "tasks")
  return out
}
