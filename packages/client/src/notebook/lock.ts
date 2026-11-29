import { bytesToBase64, newId } from "@personal/core"
import * as Y from "yjs"
import type { Stored } from "../data/db"
import type { Store } from "../data/store"
import { deriveNoteKey, encryptBytes, isEncrypted, makeLockCheck } from "../sync/note-crypto"
import { MAX_PIN_LENGTH, MIN_PIN_LENGTH, forgetUnlockedKey, rememberUnlockedKey, unlockNote } from "../sync/note-lock"
import { plainUpdates } from "../sync/note-docs"
import { isNotebook } from "./notebook"
import { deriveSearchText, pageMaps } from "./page-doc"

/**
 * Locked notebooks (docs/plans/notebooks-data-model.md 7.1, docs/security.md). Every page doc is
 * encrypted with the notebook's key. Locking is resumable, in this order:
 *   1. derive the key;
 *   2. write locked, lock_salt and lock_check on the note;
 *   3-4. for each page (trashed ones too): move title and search_text into the page doc's meta,
 *        replace its whole history with one encrypted snapshot, then blank them on the record;
 *   5. blank and trash version snapshots;
 *   6. delete page_cache thumbnails.
 * Steps 3-6 are the "sweep", which also runs on every unlock: it encrypts any plaintext that
 * reached the device meanwhile (another device's edits made before it learned of the lock, or a
 * lock interrupted part way), so a crash at any point is finished by the next unlock.
 *
 * Known limit (the lost-edit window, as for notes): a snapshot replaces every server update of
 * the page, so an edit another device pushed after this device's last pull is dropped.
 */

export type SweepReport = { pagesEncrypted: number; recordsBlanked: number; versionsBlanked: number; thumbnailsDeleted: number }

/** Test hook: called after each step; throw from it to simulate a crash. */
export type LockProbe = (step: string) => void

/**
 * Swap a doc's whole local log for one snapshot, and queue it to replace every server update.
 * Only if the log still holds exactly `readIds` (an edit saved meanwhile means: read again).
 */
async function swapLog(store: Store, docId: string, readIds: Set<string>, snapshot: Uint8Array): Promise<boolean> {
  const { db } = store
  return db.transaction("rw", [db.doc_updates, db.doc_outbox], async () => {
    const current = await db.doc_updates.where("note_id").equals(docId).primaryKeys()
    if (current.length !== readIds.size || current.some((id) => !readIds.has(id))) return false
    const id = newId()
    await db.doc_updates.bulkDelete(current)
    await db.doc_outbox.where("note_id").equals(docId).delete()
    await db.doc_updates.add({ id, note_id: docId, update: snapshot, synced: 0, created_at: Date.now() })
    await db.doc_outbox.add({ id, note_id: docId, update: snapshot, compacts_up_to: Number.MAX_SAFE_INTEGER })
    return true
  })
}

/** Read a doc's log (decrypting with `key`), let `edit` change it, and store the result as one snapshot. */
async function rewriteDoc(store: Store, docId: string, key: CryptoKey | undefined, encrypt: boolean, edit: (doc: Y.Doc) => void): Promise<Y.Doc> {
  for (let attempt = 0; ; attempt++) {
    const rows = await store.db.doc_updates.where("note_id").equals(docId).sortBy("created_at")
    const doc = new Y.Doc()
    const updates = await plainUpdates(rows, key)
    Y.transact(doc, () => {
      for (const u of updates) Y.applyUpdate(doc, u)
    })
    edit(doc)
    const state = Y.encodeStateAsUpdate(doc)
    const payload = encrypt && key ? await encryptBytes(key, state) : state
    if (await swapLog(store, docId, new Set(rows.map((r) => r.id)), payload)) return doc
    if (attempt >= 5) throw new Error("The page kept changing while it was being locked")
  }
}

/**
 * Steps 3-6 of locking; idempotent. Pages whose log is already all ciphertext and whose record
 * is already blank are left alone, so a sweep with nothing to do writes nothing.
 */
export async function sweepLockedNotebook(store: Store, noteId: string, key: CryptoKey, probe: LockProbe = () => {}): Promise<SweepReport> {
  const report: SweepReport = { pagesEncrypted: 0, recordsBlanked: 0, versionsBlanked: 0, thumbnailsDeleted: 0 }
  const pages = await store.db.note_pages.where("note_id").equals(noteId).toArray()
  for (const page of pages) {
    const title = page.title ?? ""
    const searchText = page.search_text ?? ""
    const rows = await store.db.doc_updates.where("note_id").equals(page.id).toArray()
    if (rows.some((r) => !isEncrypted(r.update)) || title || searchText) {
      await rewriteDoc(store, page.id, key, true, (doc) => {
        const { meta } = pageMaps(doc)
        doc.transact(() => {
          if (title) meta.set("title", title)
          if (searchText) meta.set("search_text", searchText)
        })
      })
      report.pagesEncrypted++
      probe(`page-encrypted:${page.id}`)
    }
    if (title || searchText) {
      await store.update("note_pages", page.id, { title: "", search_text: "" })
      report.recordsBlanked++
      probe(`page-blanked:${page.id}`)
    }
  }
  // Version snapshots are plaintext: blank them (the server copy too) and move them to Trash.
  const nowIso = new Date().toISOString()
  for (const v of await store.db.note_versions.where("note_id").equals(noteId).toArray()) {
    if (v.snapshot === "" && v.deleted_at) continue
    await store.update("note_versions", v.id, { snapshot: "", ...(v.deleted_at ? {} : { deleted_at: nowIso }) })
    report.versionsBlanked++
  }
  probe("versions-blanked")
  const ids = pages.map((p) => p.id)
  report.thumbnailsDeleted = (await store.db.page_cache.bulkGet(ids)).filter(Boolean).length
  await store.db.page_cache.bulkDelete(ids)
  probe("thumbnails-deleted")
  return report
}

/**
 * The notebook's Argon2id salt: derived from its id, not random. Two devices that lock the same
 * notebook while out of touch (offline, or a sync response lost) then derive the SAME key from the
 * same PIN, so pages one of them encrypted stay readable whichever lock write wins. A salt has to
 * be unique, not secret; a note id is unique. (A random salt per lock made the losing device's
 * pages unreadable: found by the notebook Gate.) Two different PINs chosen concurrently still
 * conflict; docs/security.md names that limit.
 */
export async function notebookSalt(noteId: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("personal-notebook-lock-salt:" + noteId))
  return bytesToBase64(new Uint8Array(digest).slice(0, 16))
}

/** Lock a notebook with a PIN. Returns the key (kept for this session). */
export async function lockNotebook(store: Store, note: Stored<"notes">, pin: string, probe: LockProbe = () => {}): Promise<CryptoKey> {
  if (!isNotebook(note)) throw new Error("Not a notebook")
  if (note.locked) throw new Error("Notebook is already locked")
  if (!/^\d+$/.test(pin) || pin.length < MIN_PIN_LENGTH || pin.length > MAX_PIN_LENGTH) throw new Error(`Use ${MIN_PIN_LENGTH} to ${MAX_PIN_LENGTH} digits`)
  const salt = await notebookSalt(note.id)
  const key = await deriveNoteKey(pin, salt)
  probe("key-derived")
  await store.update("notes", note.id, { locked: true, lock_salt: salt, lock_check: await makeLockCheck(key) })
  rememberUnlockedKey(note.id, key)
  probe("note-locked")
  await sweepLockedNotebook(store, note.id, key, probe)
  return key
}

/** Check the PIN, keep the key for this session, and run the plaintext sweep. Throws WrongPinError. */
export async function unlockNotebook(store: Store, note: Stored<"notes">, pin: string, probe: LockProbe = () => {}): Promise<CryptoKey> {
  const key = await unlockNote(note, pin)
  await sweepLockedNotebook(store, note.id, key, probe)
  return key
}

/**
 * Remove the lock: every page goes back to plaintext, titles move back to the records and
 * search_text is derived again. Resumable: until the note itself is unlocked (the last write),
 * the next unlock's sweep re-encrypts any page already done.
 */
export async function removeNotebookLock(store: Store, note: Stored<"notes">, key: CryptoKey, probe: LockProbe = () => {}): Promise<void> {
  if (!isNotebook(note) || !note.locked) throw new Error("Notebook is not locked")
  const pages = await store.db.note_pages.where("note_id").equals(note.id).toArray()
  for (const page of pages) {
    let title = ""
    const doc = await rewriteDoc(store, page.id, key, false, (d) => {
      const { meta } = pageMaps(d)
      const t = meta.get("title")
      title = typeof t === "string" ? t : (page.title ?? "")
      d.transact(() => {
        if (meta.has("title")) meta.delete("title")
        if (meta.has("search_text")) meta.delete("search_text")
      })
    })
    await store.update("note_pages", page.id, { title: title.slice(0, 200), search_text: deriveSearchText(doc) })
    probe(`page-decrypted:${page.id}`)
  }
  await store.update("notes", note.id, { locked: false, lock_salt: null, lock_check: null })
  forgetUnlockedKey(note.id)
}
