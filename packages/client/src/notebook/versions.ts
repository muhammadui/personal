import { base64ToBytes, bytesToBase64 } from "@personal/core"
import * as Y from "yjs"
import type { Stored } from "../data/db"
import type { Store } from "../data/store"
import { pageMaps, PAGE_LOCAL } from "./page-doc"

/**
 * Version history per notebook page (docs/plans/notebooks-data-model.md 7.3): `note_versions`
 * rows with `page_id` set (note_id stays the notebook). An hourly snapshot per edited page, one
 * before every restore; at most 10 per page and one per day once older than 24 hours. Locked
 * notebooks keep no versions. Pruned versions are blanked and trashed (tombstones, rule 5).
 */
export const PAGE_SNAPSHOT_EVERY_MS = 60 * 60 * 1000
export const MAX_VERSIONS_PER_PAGE = 10
const DAY_MS = 24 * 60 * 60 * 1000
const MAX_SNAPSHOT_BYTES = 3_500_000

export async function pageVersionsFor(store: Store, pageId: string): Promise<Stored<"note_versions">[]> {
  const page = await store.db.note_pages.get(pageId)
  if (!page) return []
  const all = await store.db.note_versions.where("note_id").equals(page.note_id).toArray()
  return all.filter((v) => v.page_id === pageId && !v.deleted_at && v.snapshot !== "").sort((a, b) => b.created_at.localeCompare(a.created_at) || (a.id < b.id ? 1 : -1))
}

/** Which of these versions (newest first) the retention rules drop. */
export function versionsToPrune(versions: Stored<"note_versions">[], now: number): Stored<"note_versions">[] {
  const keep: Stored<"note_versions">[] = []
  const drop: Stored<"note_versions">[] = []
  const daysSeen = new Set<string>()
  for (const v of versions) {
    const at = Date.parse(v.created_at)
    if (now - at > DAY_MS) {
      const day = v.created_at.slice(0, 10) // UTC day; the newest of each day stays
      if (daysSeen.has(day)) {
        drop.push(v)
        continue
      }
      daysSeen.add(day)
    }
    if (keep.length >= MAX_VERSIONS_PER_PAGE) drop.push(v)
    else keep.push(v)
  }
  return drop
}

export async function prunePageVersions(store: Store, pageId: string, now = Date.now()): Promise<number> {
  const drop = versionsToPrune(await pageVersionsFor(store, pageId), now)
  const iso = new Date(now).toISOString()
  for (const v of drop) await store.update("note_versions", v.id, { snapshot: "", deleted_at: iso })
  return drop.length
}

export async function snapshotPage(store: Store, pageId: string, doc: Y.Doc, reason: "hourly" | "restore" | "manual", now = Date.now()): Promise<string | null> {
  const page = await store.db.note_pages.get(pageId)
  if (!page) return null
  const note = await store.db.notes.get(page.note_id)
  if (!note || note.locked) return null
  const state = Y.encodeStateAsUpdate(doc)
  if (state.length > MAX_SNAPSHOT_BYTES) return null
  const id = await store.create("note_versions", { note_id: page.note_id, page_id: pageId, snapshot: bytesToBase64(state), reason })
  await prunePageVersions(store, pageId, now)
  return id
}

/** Call after edits to a page: an hourly snapshot when the last one is older than an hour. */
export async function maybeHourlyPageSnapshot(store: Store, pageId: string, doc: Y.Doc, now = Date.now()): Promise<boolean> {
  const [latest] = await pageVersionsFor(store, pageId)
  if (latest && now - Date.parse(latest.created_at) < PAGE_SNAPSHOT_EVERY_MS) return false
  return (await snapshotPage(store, pageId, doc, "hourly", now)) !== null
}

function sameBytes(a: Uint8Array | undefined, b: Uint8Array | undefined): boolean {
  if (!a || !b || a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false
  return true
}

function itemJson(m: Y.Map<unknown>): string {
  return JSON.stringify(Object.fromEntries([...m.entries()].map(([k, v]) => [k, v instanceof Y.Text ? { text: v.toString() } : v]).sort(([a], [b]) => String(a).localeCompare(String(b)))))
}

/**
 * Restore a page to a version. The current state is saved first; then, in one transaction, the
 * live maps are made equal to the version's: keys the version lacks are deleted, keys it has are
 * put back. Deletes only reach what this device has seen, so strokes another device added
 * offline meanwhile survive the merge.
 */
export async function restorePageVersion(store: Store, pageId: string, doc: Y.Doc, version: Stored<"note_versions">): Promise<void> {
  if (version.snapshot === "" || version.page_id !== pageId) throw new Error("This version is empty")
  await snapshotPage(store, pageId, doc, "restore")
  const old = new Y.Doc()
  Y.applyUpdate(old, base64ToBytes(version.snapshot))
  const from = pageMaps(old)
  const to = pageMaps(doc)
  doc.transact(() => {
    for (const name of ["strokes", "patches", "cuts"] as const) {
      const src = from[name]
      const dst = to[name]
      for (const k of [...dst.keys()]) if (!src.has(k)) dst.delete(k)
      for (const [k, v] of src.entries()) if (!sameBytes(dst.get(k), v)) dst.set(k, v)
    }
    for (const k of [...to.items.keys()]) if (!from.items.has(k)) to.items.delete(k)
    for (const [k, m] of from.items.entries()) {
      const cur = to.items.get(k)
      if (cur && itemJson(cur) === itemJson(m)) continue
      const copy = new Y.Map<unknown>()
      to.items.set(k, copy)
      for (const [f, v] of m.entries()) copy.set(f, v instanceof Y.Text ? new Y.Text(v.toString()) : v)
    }
    const ocr = from.meta.get("ocr")
    if (ocr === undefined) {
      if (to.meta.has("ocr")) to.meta.delete("ocr")
    } else if (JSON.stringify(to.meta.get("ocr")) !== JSON.stringify(ocr)) to.meta.set("ocr", ocr)
  }, PAGE_LOCAL)
  old.destroy()
}
