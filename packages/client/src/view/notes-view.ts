import type { Stored } from "../data/db"
import { folderPath } from "../data/folders"

/**
 * The Notes screen's filters (PhoneNotes / Notes): the search box (title, text and tag names, "#"
 * optional) and the Pinned chip.
 */
export function filterNotes(
  notes: Stored<"notes">[],
  opts: { query: string; pinnedOnly: boolean; noteTags: Map<string, Stored<"tags">[]> },
): Stored<"notes">[] {
  const q = opts.query.trim().toLowerCase()
  const tagQ = q.replace(/^#/, "")
  return notes.filter(
    (n) =>
      (!opts.pinnedOnly || n.pinned) &&
      (!q ||
        n.title.toLowerCase().includes(q) ||
        (n.plain_text ?? "").toLowerCase().includes(q) ||
        (opts.noteTags.get(n.id) ?? []).some((t) => t.name.toLowerCase().includes(tagQ))),
  )
}

/**
 * Folder names shown on a note, e.g. "Work · Meetings". Inside a folder only the part below it is
 * shown, and nothing for notes directly in it.
 */
export function noteFolderLabel(note: Stored<"notes">, folders: Stored<"folders">[], current?: Stored<"folders">): string | undefined {
  if (!note.folder_id || note.folder_id === current?.id) return undefined
  const names = folderPath(folders, note.folder_id).map((f) => f.name)
  const below = current ? names.slice(folderPath(folders, current.id).length) : names
  return below.length ? below.join(" · ") : undefined
}
