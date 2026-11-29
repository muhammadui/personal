import { PERSONAL_NAMESPACE, SYNCED_TABLES } from "@personal/core"
import { v5 as uuidv5 } from "uuid"
import { globalTimers, type Environment, type Timers } from "../platform"
import type { Store } from "./store"

export const WAITING_AFTER_MS = 10 * 60 * 1000
export const PURGE_AFTER_MS = 30 * 24 * 60 * 60 * 1000

/** One "changes waiting" notice per device, reused rather than stacked. */
export function waitingNoticeId(deviceId: string): string {
  return uuidv5(`sync-waiting:${deviceId}`, PERSONAL_NAMESPACE)
}

/**
 * docs/sync.md "Storage persistence": when changes have waited more than 10 minutes while the
 * device is online, say so in the notification centre; clear it once they are pushed.
 */
export async function updateWaitingNotice(store: Store, online: boolean, now = Date.now()): Promise<void> {
  const id = waitingNoticeId(store.deviceId)
  const oldest = await store.db.outbox.orderBy("seq").first()
  const count = await store.pendingCount()
  const existing = await store.db.notifications.get(id)
  const stale = oldest !== undefined && now - oldest.created_at > WAITING_AFTER_MS
  if (online && stale && count > 0) {
    const title = count === 1 ? "1 change waiting to sync" : `${count} changes waiting to sync`
    const body = "Saved on this device. It will sync when the connection works again."
    if (!existing) {
      await store.create("notifications", { kind: "sync", title, body, link: "/settings", read_at: null, occurrence_id: null }, id)
    } else if (existing.title !== title || existing.read_at || existing.deleted_at) {
      await store.update("notifications", id, { title, body, read_at: null, deleted_at: null })
    }
  } else if (count === 0 && existing && !existing.read_at && !existing.deleted_at) {
    await store.update("notifications", id, { read_at: new Date(now).toISOString() })
  }
}

/**
 * Drop local copies of records that have been in Trash for more than 30 days. The server purges
 * the same rows daily; this is a local cleanup only, so nothing goes to the outbox.
 */
export async function purgeLocalTombstones(store: Store, now = Date.now()): Promise<number> {
  const { db } = store
  const cutoff = new Date(now - PURGE_AFTER_MS).toISOString()
  let purged = 0
  const purgedNotes: string[] = []
  const purgedPages: string[] = []
  for (const table of SYNCED_TABLES) {
    const t = db.recordTable(table)
    const old = await t.filter((r) => Boolean(r.deleted_at) && (r.deleted_at as string) < cutoff).primaryKeys()
    if (old.length > 0) {
      await t.bulkDelete(old)
      if (table === "notes") purgedNotes.push(...old)
      if (table === "note_pages") purgedPages.push(...old)
      purged += old.length
    }
  }
  // The same cascades as the server's purge job (apps/api/src/purge.ts): a purged note takes its
  // notebook pages, every purged note and page takes its doc log, and orphaned versions go too.
  if (purgedNotes.length > 0) {
    const children = await db.note_pages.where("note_id").anyOf(purgedNotes).primaryKeys()
    await db.note_pages.bulkDelete(children)
    purgedPages.push(...children)
    purged += children.length
  }
  const notes = new Set(purgedNotes)
  const pages = new Set(purgedPages)
  if (notes.size > 0 || pages.size > 0) {
    const orphans = await db.note_versions.filter((v) => notes.has(v.note_id) || (v.page_id !== undefined && v.page_id !== null && pages.has(v.page_id))).primaryKeys()
    await db.note_versions.bulkDelete(orphans)
    purged += orphans.length
    const docIds = [...purgedNotes, ...purgedPages]
    await db.doc_updates.where("note_id").anyOf(docIds).delete()
    await db.page_cache.bulkDelete(purgedPages)
  }
  return purged
}

/**
 * Background upkeep for an open session: purge old local tombstones once, then refresh the
 * "changes waiting" notice every minute and whenever the sync status changes. Returns a stop
 * function.
 */
export function startMaintenance(
  store: Store,
  engine: { subscribe(fn: () => void): () => void },
  env: Pick<Environment, "isOnline">,
  timers: Timers = globalTimers,
): () => void {
  const maintain = () => {
    void updateWaitingNotice(store, env.isOnline()).catch((e: unknown) => console.error("Waiting notice failed", e))
  }
  void purgeLocalTombstones(store).catch((e: unknown) => console.error("Local purge failed", e))
  const timer = timers.setInterval(maintain, 60_000)
  const unsubscribe = engine.subscribe(maintain)
  return () => {
    timers.clearInterval(timer)
    unsubscribe()
  }
}
