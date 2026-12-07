import type * as Y from "yjs"
import { firstLine } from "../view/format"
import type { Store } from "../data/store"
import { globalTimers, type TimerHandle, type Timers } from "../platform"
import { docPlainText } from "./note-docs"
import { maybeHourlySnapshot } from "./note-versions"

export const SAVE_DELAY_MS = 800
/** Version history: try an hourly snapshot this long after typing stops. */
export const SNAPSHOT_DELAY_MS = 5000
export const MAX_PLAIN_TEXT = 200_000

export type NoteAutosave = {
  /** Write the title and plain text now if a save is waiting. */
  flush: () => Promise<void>
  /** Stop watching; a waiting save is written first. */
  close: () => Promise<void>
}

/**
 * Keeps a note's title (its first line) and plain text (for lists and search) in step with its
 * body, a short pause after each local edit, and takes the hourly version snapshot. The body
 * itself is saved by `openNoteDoc`. Locked notes never get plain text written (it would be
 * stored and synced unencrypted). Used by the web editor and the phone editor.
 */
export function watchNoteText(store: Store, noteId: string, doc: Y.Doc, timers: Timers = globalTimers): NoteAutosave {
  let timer: TimerHandle | undefined
  let snapTimer: TimerHandle | undefined

  const save = async () => {
    timer = undefined
    const text = docPlainText(doc)
    const title = firstLine(text)
    const note = await store.db.notes.get(noteId)
    if (!note || note.deleted_at) return
    const plain = note.locked ? "" : text.slice(0, MAX_PLAIN_TEXT)
    // A template's title is its name (renamed on its own), not its first line.
    const template = note.is_template === true
    if ((template || note.title === title) && (note.plain_text ?? "") === plain) return
    await store.update("notes", noteId, template ? { plain_text: plain } : { title, plain_text: plain })
  }
  const saveLogged = () => save().catch((e: unknown) => console.error("Could not save note title", e))
  const snapshot = () => {
    snapTimer = undefined
    void maybeHourlySnapshot(store, noteId, doc).catch((e: unknown) => console.error("Could not save a version", e))
  }
  const onUpdate = (_update: Uint8Array, origin: unknown) => {
    if (origin === "remote") return
    if (timer !== undefined) timers.clearTimeout(timer)
    timer = timers.setTimeout(() => void saveLogged(), SAVE_DELAY_MS)
    if (snapTimer !== undefined) timers.clearTimeout(snapTimer)
    snapTimer = timers.setTimeout(snapshot, SNAPSHOT_DELAY_MS)
  }
  doc.on("update", onUpdate)

  const flush = async () => {
    if (timer === undefined) return
    timers.clearTimeout(timer)
    await saveLogged()
  }
  return {
    flush,
    async close() {
      doc.off("update", onUpdate)
      if (snapTimer !== undefined) timers.clearTimeout(snapTimer)
      await flush()
    },
  }
}
