import { MAX_DOC_UPDATE_BYTES, newId } from "@personal/core"
import * as Y from "yjs"
import type { Store } from "../data/store"
import { encryptBytes, isEncrypted } from "../sync/note-crypto"
import { plainUpdates } from "../sync/note-docs"
import { removeOrphans } from "./page-doc"

/**
 * Compact a page doc's log into one snapshot (plan section 10b.5). Unlike `compactNoteDoc`,
 * which joins updates with `Y.mergeUpdates` (that keeps every deleted item's content for ever),
 * this loads the doc and runs `Y.encodeStateAsUpdate`, so erased strokes are garbage-collected.
 * Orphan patches and cuts (their stroke was erased) are dropped first.
 *
 * Runs only when every local edit of the page has been pushed; the snapshot lets the server drop
 * every update up to this device's cursor. With `key` (a locked notebook) the snapshot is
 * encrypted; without it, a page with encrypted rows is left alone.
 * Returns true when the log was replaced.
 */
export async function compactPageDoc(store: Store, pageId: string, opts: { key?: CryptoKey; minUpdates?: number; now?: () => number } = {}): Promise<boolean> {
  const { db } = store
  const minUpdates = opts.minUpdates ?? 50
  if ((await db.doc_outbox.where("note_id").equals(pageId).count()) > 0) return false
  const rows = await db.doc_updates.where("note_id").equals(pageId).sortBy("created_at")
  if (rows.length < Math.max(1, minUpdates)) return false
  if (!opts.key && rows.some((r) => isEncrypted(r.update))) return false

  // Decrypting and encrypting are async WebCrypto calls, so they run outside any Dexie
  // transaction; the swap below re-checks that nothing changed meanwhile.
  const doc = new Y.Doc()
  const updates = await plainUpdates(rows, opts.key)
  Y.transact(doc, () => {
    for (const u of updates) Y.applyUpdate(doc, u)
  })
  removeOrphans(doc)
  const state = Y.encodeStateAsUpdate(doc)
  doc.destroy()
  if (state.length > MAX_DOC_UPDATE_BYTES) return false
  const payload = opts.key ? await encryptBytes(opts.key, state) : state
  const ids = new Set(rows.map((r) => r.id))

  return db.transaction("rw", [db.doc_updates, db.doc_outbox, db.sync_state], async () => {
    if ((await db.doc_outbox.where("note_id").equals(pageId).count()) > 0) return false
    const current = await db.doc_updates.where("note_id").equals(pageId).primaryKeys()
    if (current.length !== ids.size || current.some((id) => !ids.has(id))) return false
    const cursor = ((await db.sync_state.get("cursor"))?.value as number | undefined) ?? 0
    const id = newId()
    await db.doc_updates.bulkDelete(current)
    await db.doc_updates.add({ id, note_id: pageId, update: payload, synced: 0, created_at: (opts.now ?? Date.now)() })
    await db.doc_outbox.add({ id, note_id: pageId, update: payload, compacts_up_to: cursor })
    return true
  })
}
