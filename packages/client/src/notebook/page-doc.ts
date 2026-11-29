import {
  composeAffine,
  decodeCut,
  decodePatch,
  decodeStroke,
  encodeCut,
  encodePatch,
  encodeStroke,
  err,
  IDENTITY,
  isStrokeKey,
  makeStrokeKey,
  newId,
  ok,
  strokeSeq,
  type Affine,
  type CutV1,
  type PatchV1,
  type Result,
  type StrokeV1,
} from "@personal/core"
import * as Y from "yjs"

/**
 * The Yjs layout of one notebook page (docs/plans/notebooks-data-model.md section 4).
 * Doc id = note_pages.id, gc on.
 *
 *   strokes : Y.Map<Uint8Array>   StrokeKey -> StrokeV1 bytes. IMMUTABLE: a key is never re-set
 *                                 (only an undo of an erase restores the same bytes under it)
 *   patches : Y.Map<Uint8Array>   StrokeKey -> PatchV1, last write wins
 *   cuts    : Y.Map<Uint8Array>   `${StrokeKey}/${cutId}` -> CutV1
 *   items   : Y.Map<Y.Map>        ItemKey -> text box, image or sticker
 *   meta    : Y.Map<unknown>      "v": 1; "ocr": OcrResult; "title"/"search_text" only while locked
 *
 * Merge rules: concurrent strokes union (different keys); erase wins over a concurrent move (the
 * geometry key is gone, an orphan patch is ignored and dropped at compaction); concurrent partial
 * erases union (different cut keys); two moves of one stroke: one wins, the same everywhere.
 */

/** Transaction origin of local ink edits; the page undo manager tracks it. */
export const PAGE_LOCAL = "page-local"

/** Per-page caps (plan section 11): warn at 4,000 strokes or 700 KB, hard stop at 900 KB or 6,000 strokes. */
export const PAGE_WARN_STROKES = 4_000
export const PAGE_WARN_BYTES = 700_000
export const PAGE_MAX_BYTES = 900_000
export const PAGE_MAX_STROKES = 6_000

export type ItemKind = "text" | "image" | "sticker"
export type ItemLayer = "under" | "over"

export type OcrResult = { v: 1; text: string; basis: string; engine: "mlkit" | "vision"; lang: string; at: string }

export function pageMaps(doc: Y.Doc) {
  return {
    strokes: doc.getMap<Uint8Array>("strokes"),
    patches: doc.getMap<Uint8Array>("patches"),
    cuts: doc.getMap<Uint8Array>("cuts"),
    items: doc.getMap<Y.Map<unknown>>("items"),
    meta: doc.getMap<unknown>("meta"),
  }
}

/**
 * The highest Lamport sequence this doc has ever seen, erased strokes included: a deleted map
 * entry keeps its key (only its content is garbage-collected), so a stroke drawn after an erase
 * still sorts above the erased one if that erase is later undone.
 */
export function highestStrokeSeq(doc: Y.Doc): number {
  let top = 0
  for (const key of pageMaps(doc).strokes._map.keys()) top = Math.max(top, strokeSeq(key))
  return top
}

export type PageStats = { strokes: number; bytes: number; warn: boolean; full: boolean }

export function pageStats(doc: Y.Doc): PageStats {
  const { strokes, patches, cuts } = pageMaps(doc)
  let bytes = 0
  for (const v of strokes.values()) bytes += v.length
  for (const v of patches.values()) bytes += v.length
  for (const v of cuts.values()) bytes += v.length
  const n = strokes.size
  return { strokes: n, bytes, warn: n >= PAGE_WARN_STROKES || bytes >= PAGE_WARN_BYTES, full: n >= PAGE_MAX_STROKES || bytes >= PAGE_MAX_BYTES }
}

export type AddStrokeError = "invalid" | "too_large" | "page_full"

/** Add one stroke above everything this device has seen on the page. Returns its key. */
export function addStroke(doc: Y.Doc, stroke: StrokeV1, random: () => number = Math.random): Result<string, AddStrokeError> {
  const enc = encodeStroke(stroke)
  if (!enc.ok) return enc
  const stats = pageStats(doc)
  if (stats.full || stats.bytes + enc.value.length > PAGE_MAX_BYTES) return err("page_full", "This page is full. Add a new page.")
  const { strokes, meta } = pageMaps(doc)
  const key = makeStrokeKey(highestStrokeSeq(doc) + 1, random)
  doc.transact(() => {
    if (meta.get("v") === undefined) meta.set("v", 1)
    strokes.set(key, enc.value)
  }, PAGE_LOCAL)
  return ok(key)
}

/** Erase whole strokes: the geometry, its patch and its cuts go in one transaction. */
export function eraseStrokes(doc: Y.Doc, keys: readonly string[]): void {
  const { strokes, patches, cuts } = pageMaps(doc)
  const gone = new Set(keys)
  doc.transact(() => {
    for (const k of keys) {
      if (strokes.has(k)) strokes.delete(k)
      if (patches.has(k)) patches.delete(k)
    }
    for (const ck of [...cuts.keys()]) if (gone.has(ck.slice(0, ck.indexOf("/")))) cuts.delete(ck)
  }, PAGE_LOCAL)
}

export type PatchChange = { affine?: Affine; colour?: number | null; widthScale?: number | null }

/**
 * Move, resize or recolour strokes (lasso). A transform is composed onto the stroke's current
 * patch; colour and width replace it. Strokes that are gone are skipped.
 */
export function patchStrokes(doc: Y.Doc, keys: readonly string[], change: PatchChange): void {
  const { strokes, patches } = pageMaps(doc)
  doc.transact(() => {
    for (const k of keys) {
      if (!strokes.has(k)) continue
      const current = decodePatch(patches.get(k)) ?? { affine: IDENTITY }
      const next: PatchV1 = {
        affine: change.affine ? composeAffine(change.affine, current.affine) : current.affine,
        colour: change.colour !== undefined ? change.colour : (current.colour ?? null),
        widthScale: change.widthScale !== undefined ? change.widthScale : (current.widthScale ?? null),
      }
      const enc = encodePatch(next)
      if (enc.ok) patches.set(k, enc.value)
    }
  }, PAGE_LOCAL)
}

/** Partial erase: add one cut (eraser capsule path, stroke-local coordinates). Returns its key. */
export function cutStroke(doc: Y.Doc, strokeKey: string, cut: CutV1, random: () => number = Math.random): string | null {
  const { strokes, cuts } = pageMaps(doc)
  if (!strokes.has(strokeKey)) return null
  const enc = encodeCut(cut)
  if (!enc.ok) return null
  let id = ""
  for (let i = 0; i < 8; i++) id += Math.min(35, Math.floor(random() * 36)).toString(36)
  const key = `${strokeKey}/${id}`
  doc.transact(() => cuts.set(key, enc.value), PAGE_LOCAL)
  return key
}

export type NewItem = {
  t: ItemKind
  /** 1/20 pt. */
  x: number
  y: number
  w: number
  h: number
  rot?: number
  layer?: ItemLayer
  /** A rank (packages/core/src/rank.ts). */
  z: string
  text?: string
  font_pt?: number
  /** Design token name. */
  colour?: string
  /** Attachment id (image). */
  att?: string
  /** Built-in sticker id. */
  sticker?: string
}

export type ItemFields = Partial<Pick<NewItem, "x" | "y" | "w" | "h" | "rot" | "layer" | "z" | "font_pt" | "colour">>

export function addItem(doc: Y.Doc, item: NewItem, key: string = newId()): string {
  const { items } = pageMaps(doc)
  doc.transact(() => {
    const m = new Y.Map<unknown>()
    items.set(key, m)
    m.set("t", item.t)
    for (const f of ["x", "y", "w", "h"] as const) m.set(f, item[f])
    m.set("rot", item.rot ?? 0)
    m.set("layer", item.layer ?? "over")
    m.set("z", item.z)
    if (item.t === "text") m.set("text", new Y.Text(item.text ?? ""))
    if (item.font_pt !== undefined) m.set("font_pt", item.font_pt)
    if (item.colour !== undefined) m.set("colour", item.colour)
    if (item.att !== undefined) m.set("att", item.att)
    if (item.sticker !== undefined) m.set("sticker", item.sticker)
  }, PAGE_LOCAL)
  return key
}

export function updateItem(doc: Y.Doc, key: string, fields: ItemFields): void {
  const m = pageMaps(doc).items.get(key)
  if (!m) return
  doc.transact(() => {
    for (const [f, v] of Object.entries(fields)) if (v !== undefined) m.set(f, v)
  }, PAGE_LOCAL)
}

export function deleteItem(doc: Y.Doc, key: string): void {
  const { items } = pageMaps(doc)
  if (items.has(key)) doc.transact(() => items.delete(key), PAGE_LOCAL)
}

/** Insert (or with `remove`, delete) characters in a text box; merges letter by letter. */
export function editItemText(doc: Y.Doc, key: string, index: number, insert: string, remove = 0): void {
  const text = pageMaps(doc).items.get(key)?.get("text")
  if (!(text instanceof Y.Text)) return
  doc.transact(() => {
    const at = Math.max(0, Math.min(index, text.length))
    if (remove > 0) text.delete(at, Math.min(remove, text.length - at))
    if (insert) text.insert(at, insert)
  }, PAGE_LOCAL)
}

/** Per-page undo for this device's own edits (undo draw = delete key; undo erase = restore). */
export function createPageUndoManager(doc: Y.Doc): Y.UndoManager {
  const { strokes, patches, cuts, items } = pageMaps(doc)
  return new Y.UndoManager([strokes, patches, cuts, items], { trackedOrigins: new Set([PAGE_LOCAL]), captureTimeout: 0 })
}

// --- Render model ---------------------------------------------------------------------------

export type RenderStroke = { key: string; stroke: StrokeV1; patch: PatchV1 | null; cuts: { key: string; cut: CutV1 }[] }
export type RenderItem = {
  key: string
  t: ItemKind
  x: number
  y: number
  w: number
  h: number
  rot: number
  layer: ItemLayer
  z: string
  text: string | null
  font_pt: number | null
  colour: string | null
  att: string | null
  sticker: string | null
}
export type PageRenderModel = { strokes: RenderStroke[]; items: RenderItem[] }

const num = (v: unknown, d = 0) => (typeof v === "number" && Number.isFinite(v) ? v : d)
const strOrNull = (v: unknown) => (typeof v === "string" ? v : null)
const byKey = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)

/**
 * The canonical content of a page, as every renderer draws it: live strokes in z-order (sorted
 * keys) with their patch and cuts, then items by layer, z and key. Undecodable blobs and
 * orphan patches/cuts (their stroke was erased) are left out. Two devices with the same merged
 * doc produce deep-equal models.
 */
export function pageRenderModel(doc: Y.Doc): PageRenderModel {
  const { strokes, patches, cuts, items } = pageMaps(doc)
  const cutsByStroke = new Map<string, { key: string; cut: CutV1 }[]>()
  for (const [ck, bytes] of cuts.entries()) {
    const sk = ck.slice(0, ck.indexOf("/"))
    const cut = decodeCut(bytes)
    if (!cut || !strokes.has(sk)) continue
    const list = cutsByStroke.get(sk) ?? []
    list.push({ key: ck, cut })
    cutsByStroke.set(sk, list)
  }
  const out: RenderStroke[] = []
  for (const key of [...strokes.keys()].sort(byKey)) {
    if (!isStrokeKey(key)) continue
    const stroke = decodeStroke(strokes.get(key))
    if (!stroke) continue
    out.push({ key, stroke, patch: decodePatch(patches.get(key)), cuts: (cutsByStroke.get(key) ?? []).sort((a, b) => byKey(a.key, b.key)) })
  }
  const renderItems: RenderItem[] = []
  for (const [key, m] of items.entries()) {
    if (!(m instanceof Y.Map)) continue
    const t = m.get("t")
    if (t !== "text" && t !== "image" && t !== "sticker") continue
    const text = m.get("text")
    renderItems.push({
      key,
      t,
      x: num(m.get("x")),
      y: num(m.get("y")),
      w: num(m.get("w")),
      h: num(m.get("h")),
      rot: num(m.get("rot")),
      layer: m.get("layer") === "under" ? "under" : "over",
      z: typeof m.get("z") === "string" ? (m.get("z") as string) : "",
      text: text instanceof Y.Text ? text.toString() : null,
      font_pt: typeof m.get("font_pt") === "number" ? (m.get("font_pt") as number) : null,
      colour: strOrNull(m.get("colour")),
      att: strOrNull(m.get("att")),
      sticker: strOrNull(m.get("sticker")),
    })
  }
  renderItems.sort((a, b) => (a.layer !== b.layer ? (a.layer === "under" ? -1 : 1) : a.z !== b.z ? byKey(a.z, b.z) : byKey(a.key, b.key)))
  return { strokes: out, items: renderItems }
}

// --- Derived text ---------------------------------------------------------------------------

export const MAX_SEARCH_TEXT = 20_000

function ocrOf(doc: Y.Doc): OcrResult | null {
  const v = pageMaps(doc).meta.get("ocr")
  if (!v || typeof v !== "object") return null
  const o = v as Partial<OcrResult>
  return typeof o.text === "string" ? (o as OcrResult) : null
}

/** Store a handwriting recognition result in the page doc (R2). */
export function setPageOcr(doc: Y.Doc, ocr: OcrResult): void {
  doc.transact(() => pageMaps(doc).meta.set("ocr", ocr), PAGE_LOCAL)
}

/**
 * `note_pages.search_text`: recognised handwriting, then every text box in z-order. A pure
 * function of the merged page doc, so every device derives the same value (plan 7.5).
 */
export function deriveSearchText(doc: Y.Doc): string {
  const parts: string[] = []
  const ocr = ocrOf(doc)?.text.trim()
  if (ocr) parts.push(ocr)
  for (const item of pageRenderModel(doc).items) {
    const t = item.t === "text" ? item.text?.trim() : ""
    if (t) parts.push(t)
  }
  return parts.join("\n").slice(0, MAX_SEARCH_TEXT)
}

/** Drop patches and cuts whose stroke is gone (erase won). Used by compaction. */
export function removeOrphans(doc: Y.Doc, origin: unknown = "compact"): number {
  const { strokes, patches, cuts } = pageMaps(doc)
  const orphanPatches = [...patches.keys()].filter((k) => !strokes.has(k))
  const orphanCuts = [...cuts.keys()].filter((k) => !strokes.has(k.slice(0, k.indexOf("/"))))
  if (orphanPatches.length + orphanCuts.length === 0) return 0
  doc.transact(() => {
    for (const k of orphanPatches) patches.delete(k)
    for (const k of orphanCuts) cuts.delete(k)
  }, origin)
  return orphanPatches.length + orphanCuts.length
}
