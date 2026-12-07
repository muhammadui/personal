import type { PersonalDb, Stored } from "./db"
import type { Store } from "./store"
import { isListedNote } from "./templates"

/**
 * Note folders (docs/data-model.md `folders`): nesting via `parent_id`, notes via `notes.folder_id`.
 * There are no foreign keys between synced records, so a folder whose parent is missing or in
 * Trash shows at the top level, and a note whose folder is missing or in Trash shows in no folder
 * (docs/decisions.md). Two devices moving folders into each other offline can make a loop; the
 * tree below breaks it the same way on every device, so nothing is lost or hidden.
 */

/** Records deleted within this window of their folder or list count as "deleted with it". */
export const DELETED_TOGETHER_MS = 10_000

const alive = <T extends { deleted_at?: string | null }>(r: T) => !r.deleted_at

export type FolderNode = { folder: Stored<"folders">; depth: number; parentAlive: boolean }

export async function addFolder(store: Store, name: string, opts: { parentId?: string | null; colour?: string | null } = {}): Promise<string> {
  const clean = name.trim()
  if (!clean) throw new RangeError("A folder needs a name")
  return store.create("folders", { name: clean, parent_id: opts.parentId ?? null, colour: opts.colour ?? null, sort_order: Date.now() })
}

export async function renameFolder(store: Store, folderId: string, name: string): Promise<void> {
  const clean = name.trim()
  if (!clean) throw new RangeError("A folder needs a name")
  await store.update("folders", folderId, { name: clean })
}

/** Every live folder, in no particular order. */
export async function allFolders(db: PersonalDb): Promise<Stored<"folders">[]> {
  return (await db.folders.toArray()).filter(alive)
}

/**
 * Ids of `folderId` and every folder below it. Follows parent links only through live folders
 * and stops at loops.
 */
export function descendantIds(folders: Stored<"folders">[], folderId: string): Set<string> {
  const children = new Map<string, string[]>()
  for (const f of folders) {
    if (!f.parent_id) continue
    children.set(f.parent_id, [...(children.get(f.parent_id) ?? []), f.id])
  }
  const out = new Set<string>([folderId])
  const queue = [folderId]
  while (queue.length > 0) {
    for (const c of children.get(queue.shift()!) ?? []) {
      if (out.has(c)) continue
      out.add(c)
      queue.push(c)
    }
  }
  return out
}

/** The parent of `folderId` as the tree shows it, or null when it sits at the top level. */
function shownParent(byId: Map<string, Stored<"folders">>, folderId: string): string | null {
  const f = byId.get(folderId)
  if (!f?.parent_id || !byId.has(f.parent_id)) return null
  // A folder inside a loop is shown at the top level.
  const seen = new Set([folderId])
  let cur: string | null | undefined = f.parent_id
  while (cur && byId.has(cur)) {
    if (seen.has(cur)) return null
    seen.add(cur)
    cur = byId.get(cur)!.parent_id
  }
  return f.parent_id
}

const byOrder = (a: Stored<"folders">, b: Stored<"folders">) =>
  a.sort_order - b.sort_order || a.name.localeCompare(b.name) || a.id.localeCompare(b.id)

/**
 * Live folders flattened in display order (each parent followed by its children), with depth.
 * Pure: the same records give the same tree on every device.
 */
export function buildFolderTree(folders: Stored<"folders">[]): FolderNode[] {
  const live = folders.filter(alive)
  const byId = new Map(live.map((f) => [f.id, f]))
  const children = new Map<string | null, Stored<"folders">[]>()
  for (const f of live) {
    const p = shownParent(byId, f.id)
    children.set(p, [...(children.get(p) ?? []), f])
  }
  const out: FolderNode[] = []
  const visit = (parent: string | null, depth: number) => {
    for (const f of (children.get(parent) ?? []).sort(byOrder)) {
      out.push({ folder: f, depth, parentAlive: parent !== null })
      visit(f.id, depth + 1)
    }
  }
  visit(null, 0)
  return out
}

/** Folder names from the top down to `folderId`, e.g. ["Work", "Meetings"]. Empty for none. */
export function folderPath(folders: Stored<"folders">[], folderId: string | null | undefined): Stored<"folders">[] {
  const live = folders.filter(alive)
  const byId = new Map(live.map((f) => [f.id, f]))
  const path: Stored<"folders">[] = []
  let cur = folderId && byId.has(folderId) ? folderId : null
  const seen = new Set<string>()
  while (cur && !seen.has(cur)) {
    seen.add(cur)
    path.unshift(byId.get(cur)!)
    cur = shownParent(byId, cur)
  }
  return path
}

/**
 * Move a folder under another (or to the top level with null). Refuses to put a folder inside
 * itself or one of its own subfolders; returns false then.
 */
export async function moveFolder(store: Store, folderId: string, parentId: string | null): Promise<boolean> {
  if (parentId !== null) {
    const folders = await allFolders(store.db)
    if (descendantIds(folders, folderId).has(parentId)) return false
  }
  await store.update("folders", folderId, { parent_id: parentId })
  return true
}

/** Put a note in a folder, or in no folder with null. */
export async function moveNoteToFolder(store: Store, noteId: string, folderId: string | null): Promise<void> {
  await store.update("notes", noteId, { folder_id: folderId })
}

/** Live notes in a live folder and all its subfolders, pinned first then newest. */
export async function notesInFolder(db: PersonalDb, folderId: string): Promise<Stored<"notes">[]> {
  const folders = await allFolders(db)
  if (!folders.some((f) => f.id === folderId)) return []
  const ids = descendantIds(folders, folderId)
  const notes = (await db.notes.toArray()).filter((n) => isListedNote(n) && n.folder_id && ids.has(n.folder_id))
  return notes.sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updated_at.localeCompare(a.updated_at))
}

/** Number of live notes in each folder, counting its subfolders too. */
export async function folderNoteCounts(db: PersonalDb): Promise<Map<string, number>> {
  const folders = await allFolders(db)
  const byId = new Map(folders.map((f) => [f.id, f]))
  const direct = new Map<string, number>()
  for (const n of await db.notes.toArray()) {
    if (!isListedNote(n) || !n.folder_id || !byId.has(n.folder_id)) continue
    direct.set(n.folder_id, (direct.get(n.folder_id) ?? 0) + 1)
  }
  const counts = new Map<string, number>()
  for (const f of folders) {
    let total = 0
    for (const id of descendantIds(folders, f.id)) total += direct.get(id) ?? 0
    counts.set(f.id, total)
  }
  return counts
}

/**
 * Delete a folder: it, its subfolders and their notes all go to Trash, like deleting a list
 * (docs/decisions.md). Notes' reminders are left as they are, as for a single deleted note's tasks.
 */
export async function deleteFolder(store: Store, folderId: string): Promise<void> {
  const ids = descendantIds(await allFolders(store.db), folderId)
  for (const n of await store.db.notes.toArray()) {
    if (alive(n) && n.folder_id && ids.has(n.folder_id)) await store.remove("notes", n.id)
  }
  for (const id of ids) if (id !== folderId) await store.remove("folders", id)
  await store.remove("folders", folderId)
}

/** Restore a folder and the subfolders and notes that were deleted with it. */
export async function restoreFolder(store: Store, folderId: string): Promise<void> {
  const folder = await store.db.folders.get(folderId)
  const deletedAt = folder?.deleted_at ? Date.parse(folder.deleted_at) : null
  await store.restore("folders", folderId)
  if (deletedAt === null) return
  const together = (r: { deleted_at?: string | null }) => Boolean(r.deleted_at) && Math.abs(Date.parse(r.deleted_at!) - deletedAt) < DELETED_TOGETHER_MS
  // Walk down through folders deleted with this one (they are in Trash, so not "live").
  const all = await store.db.folders.toArray()
  const ids = descendantIds(
    all.filter((f) => f.id === folderId || together(f)),
    folderId,
  )
  for (const id of ids) {
    const f = all.find((x) => x.id === id)
    if (id !== folderId && f && together(f)) await store.restore("folders", id)
  }
  for (const n of await store.db.notes.toArray()) {
    if (n.folder_id && ids.has(n.folder_id) && together(n)) await store.restore("notes", n.id)
  }
}
