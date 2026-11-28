import { newId } from "@personal/core"
import * as Y from "yjs"
import type { Store } from "../data/store"
import { decryptBytes, encryptBytes, isEncrypted } from "./note-crypto"

const REMOTE = "remote"

/**
 * An open Yjs document. `saved()` resolves once every local edit made so far is in the log and
 * the doc outbox (edits are saved in order, one after another).
 */
export type OpenDoc = { doc: Y.Doc; ready: Promise<void>; saved: () => Promise<void>; close: () => void }
export type OpenNoteDoc = OpenDoc

/** Turn stored rows into plain Yjs updates; encrypted rows need the key. */
export async function plainUpdates(rows: { update: Uint8Array }[], key?: CryptoKey): Promise<Uint8Array[]> {
  const out: Uint8Array[] = []
  for (const r of rows) {
    if (!isEncrypted(r.update)) out.push(r.update)
    else if (key) out.push(await decryptBytes(key, r.update))
    else throw new Error("This note is locked")
  }
  return out
}

/** Build a fresh Y.Doc from a doc's whole local log (not attached to the log; read-only use). */
export async function loadDoc(store: Store, docId: string, key?: CryptoKey): Promise<Y.Doc> {
  const rows = await store.db.doc_updates.where("note_id").equals(docId).sortBy("created_at")
  const updates = await plainUpdates(rows, key)
  const doc = new Y.Doc()
  Y.transact(doc, () => {
    for (const u of updates) Y.applyUpdate(doc, u, REMOTE)
  }, REMOTE)
  return doc
}

/**
 * One Yjs document per note, and one per notebook page (docs/sync.md). `docId` is the note id or
 * the page id. The device's log of updates lives in Dexie; local edits are appended to the log
 * and the doc outbox in one transaction. With `key` (a locked note or notebook), edits are
 * encrypted before they reach the log or the outbox.
 */
export function openDoc(store: Store, docId: string, key?: CryptoKey): OpenDoc {
  const doc = new Y.Doc()
  const applied = new Set<string>()
  let saving: Promise<void> = Promise.resolve()

  const loadNew = async () => {
    const rows = (await store.db.doc_updates.where("note_id").equals(docId).sortBy("created_at")).filter((r) => !applied.has(r.id))
    const updates = await plainUpdates(rows, key)
    for (const r of rows) applied.add(r.id)
    Y.transact(
      doc,
      () => {
        for (const u of updates) Y.applyUpdate(doc, u, REMOTE)
      },
      REMOTE,
    )
  }

  const save = async (update: Uint8Array) => {
    const bytes = key ? await encryptBytes(key, update) : update
    await store.writeDocUpdate(docId, bytes)
  }
  const onUpdate = (update: Uint8Array, origin: unknown) => {
    if (origin === REMOTE) return
    saving = saving.then(() => save(update)).catch((e: unknown) => console.error("Could not save note edit", e))
  }

  const ready = loadNew().then(() => {
    doc.on("update", onUpdate)
  })
  const unsubscribe = store.onRemoteDocs((ids) => {
    if (ids.includes(docId)) void ready.then(loadNew)
  })

  return {
    doc,
    ready,
    saved: () => saving,
    close() {
      unsubscribe()
      doc.off("update", onUpdate)
      doc.destroy()
    },
  }
}

/** The original name, kept for text notes. */
export const openNoteDoc = openDoc

/** Plain text of a note body, for lists and search. */
export function docPlainText(doc: Y.Doc, field = "default"): string {
  const fragment = doc.getXmlFragment(field)
  const parts: string[] = []
  const walk = (node: Y.XmlElement | Y.XmlText | Y.XmlFragment) => {
    if (node instanceof Y.XmlText) {
      parts.push(node.toString().replace(/<[^>]+>/g, ""))
      return
    }
    node.toArray().forEach((child) => walk(child as Y.XmlElement | Y.XmlText))
    if (node instanceof Y.XmlElement && ["paragraph", "heading", "listItem", "taskItem", "codeBlock", "blockquote"].includes(node.nodeName)) {
      parts.push("\n")
    }
  }
  walk(fragment)
  return parts.join("").replace(/\n{3,}/g, "\n\n").trim()
}

/**
 * Replace a note's log with one merged update and queue a snapshot that lets the server drop
 * everything it holds up to the device's cursor. Only runs when every local edit for the note
 * has already been pushed, so the snapshot covers all server updates up to that cursor.
 */
export async function compactNoteDoc(store: Store, noteId: string, minUpdates = 50): Promise<boolean> {
  const { db } = store
  return db.transaction("rw", [db.doc_updates, db.doc_outbox, db.sync_state], async () => {
    if ((await db.doc_outbox.where("note_id").equals(noteId).count()) > 0) return false
    const rows = await db.doc_updates.where("note_id").equals(noteId).toArray()
    if (rows.length < minUpdates) return false
    if (rows.some((r) => isEncrypted(r.update))) return false // locked notes are compacted by the lock helpers
    const merged = Y.mergeUpdates(rows.map((r) => r.update))
    const cursor = ((await db.sync_state.get("cursor"))?.value as number | undefined) ?? 0
    const id = newId()
    await db.doc_updates.bulkDelete(rows.map((r) => r.id))
    await db.doc_updates.add({ id, note_id: noteId, update: merged, synced: 0, created_at: Date.now() })
    await db.doc_outbox.add({ id, note_id: noteId, update: merged, compacts_up_to: cursor })
    return true
  })
}
