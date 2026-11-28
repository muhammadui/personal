import { MAX_DOC_UPDATE_BYTES, newId } from "@personal/core"
import * as Y from "yjs"
import type { DocOutboxEntry } from "../data/db"
import type { Store } from "../data/store"
import { isEncrypted } from "./note-crypto"

/** Inputs to one merged update stay under this, so the result is well inside the server's 1 MB cap. */
const MERGE_INPUT_BYTES = 512_000

/**
 * Merge pending plaintext doc updates per note before a push (docs/sync.md "Push"), so typing
 * 30 keystrokes offline sends one doc update, not 30. Runs in one Dexie transaction: the merged
 * update replaces its rows in both `doc_outbox` and the local log `doc_updates`, under a fresh id.
 *
 * Left alone:
 * - every row of a note that has an encrypted row pending: merging needs the note key, which the
 *   sync engine never holds, and a plaintext row must never be moved after a lock snapshot;
 * - snapshot rows (`compacts_up_to`) and everything queued before them, so a snapshot is never
 *   merged and the rows behind it keep their place.
 *
 * Yjs updates commute and applying one twice is harmless, so a merged update that repeats rows the
 * server already applied (a push whose response was lost) still converges.
 * Returns how many outbox rows were removed.
 */
export async function coalesceDocOutbox(store: Store, now: () => number = Date.now): Promise<number> {
  const { db } = store
  return db.transaction("rw", [db.doc_outbox, db.doc_updates], async () => {
    const byNote = new Map<string, DocOutboxEntry[]>()
    for (const row of await db.doc_outbox.orderBy("seq").toArray()) {
      const list = byNote.get(row.note_id) ?? []
      list.push(row)
      byNote.set(row.note_id, list)
    }
    let removed = 0
    for (const [noteId, rows] of byNote) {
      if (rows.some((r) => isEncrypted(r.update))) continue
      let lastSnapshot = -1
      rows.forEach((r, i) => {
        if (r.compacts_up_to !== undefined) lastSnapshot = i
      })
      for (const group of groups(rows.slice(lastSnapshot + 1))) {
        if (group.length < 2) continue
        let merged: Uint8Array
        try {
          merged = Y.mergeUpdates(group.map((r) => r.update))
        } catch (e) {
          // Not a valid Yjs update: send the rows as they are and let the server decide.
          console.error("Could not merge pending note edits", e)
          continue
        }
        if (merged.length > MAX_DOC_UPDATE_BYTES) continue
        const ids = group.map((r) => r.id)
        const logRows = (await db.doc_updates.bulkGet(ids)).filter((r) => r !== undefined)
        const id = newId()
        await db.doc_outbox.bulkDelete(group.map((r) => r.seq as number))
        await db.doc_updates.bulkDelete(ids)
        const createdAt = logRows.length > 0 ? Math.min(...logRows.map((r) => r.created_at)) : now()
        await db.doc_updates.add({ id, note_id: noteId, update: merged, synced: 0, created_at: createdAt })
        await db.doc_outbox.add({ id, note_id: noteId, update: merged })
        removed += group.length - 1
      }
    }
    return removed
  })
}

/** Split rows, in order, into runs whose total input size stays under MERGE_INPUT_BYTES. */
function groups(rows: DocOutboxEntry[]): DocOutboxEntry[][] {
  const out: DocOutboxEntry[][] = []
  let current: DocOutboxEntry[] = []
  let size = 0
  for (const r of rows) {
    if (current.length > 0 && size + r.update.length > MERGE_INPUT_BYTES) {
      out.push(current)
      current = []
      size = 0
    }
    current.push(r)
    size += r.update.length
  }
  if (current.length > 0) out.push(current)
  return out
}
