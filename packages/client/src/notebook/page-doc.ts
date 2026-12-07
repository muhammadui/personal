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
  parseItem,
  rankBetween,
  strokeSeq,
  type Affine,
  type CutV1,
  type ItemKind,
  type ItemLayer,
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

export type { ItemKind, ItemLayer } from "@personal/core"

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

/** Kinds whose text is a Y.Text (merges letter by letter). */
const hasText = (t: ItemKind) => t === "text" || t === "sticky"

/** The smallest item side, in units (1 pt). Sizes are clamped so an item can never vanish. */
const MIN_ITEM_SIDE = 20

export function addItem(doc: Y.Doc, item: NewItem, key: string = newId()): string {
  const { items } = pageMaps(doc)
  doc.transact(() => {
    const m = new Y.Map<unknown>()
    items.set(key, m)
    m.set("t", item.t)
    for (const f of ["x", "y"] as const) m.set(f, item[f])
    for (const f of ["w", "h"] as const) m.set(f, Math.max(MIN_ITEM_SIDE, item[f]))
    m.set("rot", item.rot ?? 0)
    m.set("layer", item.layer ?? "over")
    m.set("z", item.z)
    if (hasText(item.t)) m.set("text", new Y.Text(item.text ?? ""))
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
    for (const [f, v] of Object.entries(fields)) {
      if (v === undefined) continue
      m.set(f, (f === "w" || f === "h") && typeof v === "number" ? Math.max(MIN_ITEM_SIDE, v) : v)
    }
  }, PAGE_LOCAL)
}

/** A z rank above every item on the page (new items go on top of their layer). */
export function topItemZ(doc: Y.Doc): string {
  let top: string | null = null
  for (const m of pageMaps(doc).items.values()) {
    const z = m instanceof Y.Map ? m.get("z") : null
    if (typeof z === "string" && z && (top === null || z > top)) top = z
  }
  return rankBetween(top, null) ?? rankBetween(null, null)!
}

/** Replace a text box's or sticky note's whole text with `next`, as the smallest edit (so concurrent typing elsewhere in it survives). */
/** An item's text as it is in the doc right now (null when it has none). */
export function itemText(doc: Y.Doc, key: string): string | null {
  const text = pageMaps(doc).items.get(key)?.get("text")
  return text instanceof Y.Text ? text.toString() : null
}

export function setItemText(doc: Y.Doc, key: string, next: string): void {
  const text = pageMaps(doc).items.get(key)?.get("text")
  if (!(text instanceof Y.Text)) return
  const prev = text.toString()
  if (prev === next) return
  let start = 0
  while (start < prev.length && start < next.length && prev[start] === next[start]) start++
  let endPrev = prev.length
  let endNext = next.length
  while (endPrev > start && endNext > start && prev[endPrev - 1] === next[endNext - 1]) {
    endPrev--
    endNext--
  }
  editItemText(doc, key, start, next.slice(start, endNext), endPrev - start)
}

// --- Selections (lasso) ----------------------------------------------------------------------

/** What the lasso picked: stroke keys and item keys. */
export type Selection = { strokes: readonly string[]; items: readonly string[] }
export const EMPTY_SELECTION: Selection = { strokes: [], items: [] }

export function isEmptySelection(sel: Selection): boolean {
  return sel.strokes.length === 0 && sel.items.length === 0
}

/**
 * Move or resize a selection in ONE transaction (a lasso move): the transform is composed onto
 * each stroke's patch, and each item's box is mapped through it. Transforms are expected to be
 * translate + scale (no rotation). With `scaleText`, text sizes follow the scale.
 */
export function transformSelection(doc: Y.Doc, sel: Selection, affine: Affine, opts: { scaleText?: boolean } = {}): void {
  const { items } = pageMaps(doc)
  const [a, , , d, e, f] = affine
  doc.transact(() => {
    if (sel.strokes.length) patchStrokes(doc, sel.strokes, { affine })
    for (const key of sel.items) {
      const m = items.get(key)
      if (!(m instanceof Y.Map)) continue
      const x = num(m.get("x"))
      const y = num(m.get("y"))
      const w = num(m.get("w"), MIN_ITEM_SIDE)
      const h = num(m.get("h"), MIN_ITEM_SIDE)
      const x1 = a * x + e
      const x2 = a * (x + w) + e
      const y1 = d * y + f
      const y2 = d * (y + h) + f
      m.set("x", Math.round(Math.min(x1, x2)))
      m.set("y", Math.round(Math.min(y1, y2)))
      if (a !== 1) m.set("w", Math.max(MIN_ITEM_SIDE, Math.round(Math.abs(x2 - x1))))
      if (d !== 1) m.set("h", Math.max(MIN_ITEM_SIDE, Math.round(Math.abs(y2 - y1))))
      const font = m.get("font_pt")
      if (opts.scaleText && typeof font === "number" && (a !== 1 || d !== 1)) m.set("font_pt", Math.max(4, Math.min(400, Math.round(font * Math.sqrt(Math.abs(a * d)) * 10) / 10)))
    }
  }, PAGE_LOCAL)
}

/** A separate transform per stroke, in one transaction (tidy handwriting moves each word on its own). */
export function patchStrokesEach(doc: Y.Doc, changes: ReadonlyMap<string, Affine>): void {
  if (changes.size === 0) return
  doc.transact(() => {
    for (const [key, affine] of changes) patchStrokes(doc, [key], { affine })
  }, PAGE_LOCAL)
}

/** Delete strokes and items together (one undo step). */
export function deleteSelection(doc: Y.Doc, sel: Selection): void {
  const { items } = pageMaps(doc)
  doc.transact(() => {
    if (sel.strokes.length) eraseStrokes(doc, sel.strokes)
    for (const key of sel.items) if (items.has(key)) items.delete(key)
  }, PAGE_LOCAL)
}

/** Recolour a selection: ink takes a palette index (a patch), items a design-token name. */
export function recolourSelection(doc: Y.Doc, sel: Selection, colour: { ink?: number; item?: string }): void {
  const { items } = pageMaps(doc)
  doc.transact(() => {
    if (colour.ink !== undefined && sel.strokes.length) patchStrokes(doc, sel.strokes, { colour: colour.ink })
    if (colour.item !== undefined) {
      for (const key of sel.items) {
        const m = items.get(key)
        if (m instanceof Y.Map && m.get("t") !== "image") m.set("colour", colour.item)
      }
    }
  }, PAGE_LOCAL)
}

/** A copied selection, as plain data (kept in memory; never synced until pasted). */
export type Clip = {
  strokes: { bytes: Uint8Array; patch: Uint8Array | null; cuts: Uint8Array[] }[]
  items: (Omit<NewItem, "z"> & { z?: string })[]
}

export function copySelection(doc: Y.Doc, sel: Selection): Clip {
  const { strokes, patches, cuts, items } = pageMaps(doc)
  const wanted = new Set(sel.strokes)
  const cutsBy = new Map<string, Uint8Array[]>()
  for (const [ck, bytes] of cuts.entries()) {
    const sk = ck.slice(0, ck.indexOf("/"))
    if (!wanted.has(sk)) continue
    const list = cutsBy.get(sk) ?? []
    list.push(bytes.slice())
    cutsBy.set(sk, list)
  }
  const clip: Clip = { strokes: [], items: [] }
  for (const key of [...sel.strokes].sort(byKey)) {
    const bytes = strokes.get(key)
    if (!bytes) continue
    clip.strokes.push({ bytes: bytes.slice(), patch: patches.get(key)?.slice() ?? null, cuts: cutsBy.get(key) ?? [] })
  }
  const model = new Map(pageRenderModel(doc).items.map((it) => [it.key, it]))
  for (const key of sel.items) {
    const it = model.get(key)
    if (!it || !items.has(key)) continue
    clip.items.push({
      t: it.t,
      x: it.x,
      y: it.y,
      w: it.w,
      h: it.h,
      rot: it.rot,
      layer: it.layer,
      ...(it.text !== null ? { text: it.text } : {}),
      ...(it.font_pt !== null ? { font_pt: it.font_pt } : {}),
      ...(it.colour !== null ? { colour: it.colour } : {}),
      ...(it.att !== null ? { att: it.att } : {}),
      ...(it.sticker !== null ? { sticker: it.sticker } : {}),
    })
  }
  return clip
}

/**
 * Paste a clip, moved by (dx, dy) units, in one transaction: strokes get new keys above
 * everything on the page (in their copied order) with their patch and cuts; items get new ids on
 * top. Returns the new selection, or an error when the page would be too full.
 */
export function pasteClip(doc: Y.Doc, clip: Clip, dx: number, dy: number, random: () => number = Math.random): Result<Selection, AddStrokeError> {
  const stats = pageStats(doc)
  const extra = clip.strokes.reduce((n, s) => n + s.bytes.length + (s.patch?.length ?? 0) + s.cuts.reduce((m, c) => m + c.length, 0), 0)
  if (stats.strokes + clip.strokes.length > PAGE_MAX_STROKES || stats.bytes + extra > PAGE_MAX_BYTES) return err("page_full", "This page is full. Add a new page.")
  const { strokes, patches, cuts, meta } = pageMaps(doc)
  const shift: Affine = [1, 0, 0, 1, dx, dy]
  const out: { strokes: string[]; items: string[] } = { strokes: [], items: [] }
  doc.transact(() => {
    if (meta.get("v") === undefined) meta.set("v", 1)
    let seq = highestStrokeSeq(doc)
    for (const s of clip.strokes) {
      if (!decodeStroke(s.bytes)) continue
      const key = makeStrokeKey(++seq, random)
      strokes.set(key, s.bytes.slice())
      const current = decodePatch(s.patch) ?? { affine: IDENTITY }
      const enc = encodePatch({ ...current, affine: composeAffine(shift, current.affine) })
      if (enc.ok) patches.set(key, enc.value)
      for (const c of s.cuts) {
        let id = ""
        for (let i = 0; i < 8; i++) id += Math.min(35, Math.floor(random() * 36)).toString(36)
        cuts.set(`${key}/${id}`, c.slice())
      }
      out.strokes.push(key)
    }
    let z = topItemZ(doc)
    for (const it of clip.items) {
      out.items.push(addItem(doc, { ...it, x: Math.round(it.x + dx), y: Math.round(it.y + dy), z }))
      z = rankBetween(z, null) ?? z
    }
  }, PAGE_LOCAL)
  return ok(out)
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
    const raw: Record<string, unknown> = {}
    for (const [f, v] of m.entries()) raw[f] = v instanceof Y.Text ? v.toString() : v
    // Tolerant: kinds this build does not know, and unreadable items, are left out.
    const it = parseItem(raw)
    if (!it) continue
    renderItems.push({
      key,
      t: it.t,
      x: it.x,
      y: it.y,
      w: it.w,
      h: it.h,
      rot: it.rot,
      layer: it.layer,
      z: it.z,
      text: "text" in it ? it.text : null,
      font_pt: "font_pt" in it ? (it.font_pt ?? null) : null,
      colour: "colour" in it ? (it.colour ?? null) : null,
      att: it.t === "image" ? it.att : null,
      sticker: it.t === "sticker" ? it.sticker : null,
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
    const t = item.t === "text" || item.t === "sticky" ? item.text?.trim() : ""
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
