import type { RenderItem, Selection } from "../page-doc"
import type { CachedStroke } from "./cache"
import { boundsOverlap, cutOutline, EMPTY_BOUNDS, ringBounds, shapeIntersects, type Bounds } from "./outline"

/**
 * Lasso hit-testing (R1-5) and scribble-to-erase. Pure geometry in units (1/20 pt) on the shared
 * render model, so the phone canvas selects exactly what the web does.
 */

type XY = { x: number; y: number }

/** Even-odd point-in-polygon test (the lasso is closed back to its first point). */
export function pointInPolygon(p: XY, poly: readonly XY[]): boolean {
  let inside = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i]!
    const b = poly[j]!
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside
  }
  return inside
}

/** Up to `max` points spread evenly over a stroke's outline (outer rings). */
function samplePoints(s: CachedStroke, max = 48): XY[] {
  const all: XY[] = []
  for (const poly of s.shape) for (const [x, y] of poly[0] ?? []) all.push({ x, y })
  if (all.length <= max) return all
  const out: XY[] = []
  const step = all.length / max
  for (let i = 0; i < max; i++) out.push(all[Math.floor(i * step)]!)
  return out
}

/** The share of a stroke a lasso must enclose to pick it. */
export const LASSO_STROKE_SHARE = 0.6

/**
 * What a closed lasso picks: strokes with at least 60% of their outline inside it, and items whose
 * centre is inside it.
 */
export function lassoHits(lasso: readonly XY[], strokes: Iterable<CachedStroke>, items: readonly RenderItem[]): Selection {
  if (lasso.length < 3) return { strokes: [], items: [] }
  const box = ringBounds(lasso.map((p) => [p.x, p.y]))
  const outStrokes: string[] = []
  for (const s of strokes) {
    if (!boundsOverlap(s.bounds, box)) continue
    const pts = samplePoints(s)
    if (!pts.length) continue
    let inside = 0
    for (const p of pts) if (pointInPolygon(p, lasso)) inside++
    if (inside / pts.length >= LASSO_STROKE_SHARE) outStrokes.push(s.key)
  }
  const outItems = items.filter((it) => pointInPolygon({ x: it.x + it.w / 2, y: it.y + it.h / 2 }, lasso)).map((it) => it.key)
  return { strokes: outStrokes, items: outItems }
}

/** The topmost item under a point (items are given in drawing order). */
export function hitItem(items: readonly RenderItem[], p: XY, pad = 0): RenderItem | null {
  for (let i = items.length - 1; i >= 0; i--) {
    const it = items[i]!
    if (p.x >= it.x - pad && p.x <= it.x + it.w + pad && p.y >= it.y - pad && p.y <= it.y + it.h + pad) return it
  }
  return null
}

/** The topmost stroke within `radius` of a point (strokes in z-order). */
export function hitStroke(strokes: readonly CachedStroke[], p: XY, radius: number): string | null {
  const probe = cutOutline({ radius, points: [p] })
  const box = ringBounds(probe)
  for (let i = strokes.length - 1; i >= 0; i--) {
    const s = strokes[i]!
    if (boundsOverlap(s.bounds, box) && shapeIntersects(s.shape, probe)) return s.key
  }
  return null
}

/** The box around a selection, or null when it is empty or gone. */
export function selectionBounds(sel: Selection, strokes: readonly CachedStroke[], items: readonly RenderItem[]): Bounds | null {
  const b: Bounds = { ...EMPTY_BOUNDS }
  const keys = new Set(sel.strokes)
  for (const s of strokes) {
    if (!keys.has(s.key) || !Number.isFinite(s.bounds.minX)) continue
    b.minX = Math.min(b.minX, s.bounds.minX)
    b.minY = Math.min(b.minY, s.bounds.minY)
    b.maxX = Math.max(b.maxX, s.bounds.maxX)
    b.maxY = Math.max(b.maxY, s.bounds.maxY)
  }
  const ik = new Set(sel.items)
  for (const it of items) {
    if (!ik.has(it.key)) continue
    b.minX = Math.min(b.minX, it.x)
    b.minY = Math.min(b.minY, it.y)
    b.maxX = Math.max(b.maxX, it.x + it.w)
    b.maxY = Math.max(b.maxY, it.y + it.h)
  }
  return Number.isFinite(b.minX) ? b : null
}

/** Keep only what is still on the page (another device may have erased part of a selection). */
export function liveSelection(sel: Selection, strokes: readonly { key: string }[], items: readonly { key: string }[]): Selection {
  const s = new Set(strokes.map((x) => x.key))
  const i = new Set(items.map((x) => x.key))
  const next = { strokes: sel.strokes.filter((k) => s.has(k)), items: sel.items.filter((k) => i.has(k)) }
  return next.strokes.length === sel.strokes.length && next.items.length === sel.items.length ? sel : next
}

/**
 * The frame to show an endless board in (PDF export, presentation): everything on it plus a
 * margin, in points, at least `min` in size. An empty board gets the default board at the origin.
 */
export function contentFrame(strokes: readonly CachedStroke[], items: readonly RenderItem[], marginPt = 40, min = { w: 800, h: 600 }): { x: number; y: number; width_pt: number; height_pt: number } {
  const all = selectionBounds({ strokes: strokes.map((s) => s.key), items: items.map((i) => i.key) }, strokes, items)
  if (!all) return { x: -min.w / 2, y: -min.h / 2, width_pt: min.w, height_pt: min.h }
  const u = 20
  let x = all.minX / u - marginPt
  let y = all.minY / u - marginPt
  let w = (all.maxX - all.minX) / u + 2 * marginPt
  let h = (all.maxY - all.minY) / u + 2 * marginPt
  if (w < min.w) {
    x -= (min.w - w) / 2
    w = min.w
  }
  if (h < min.h) {
    y -= (min.h - h) / 2
    h = min.h
  }
  // The largest PDF page side.
  return { x, y, width_pt: Math.min(w, 14_400), height_pt: Math.min(h, 14_400) }
}

// --- Scribble to erase ---------------------------------------------------------------------

/**
 * Is this pen stroke a scribble (a quick back-and-forth over ink, to erase it)? At least five
 * reversals along its main direction, and a path much longer than its size.
 */
export function isScribble(points: readonly XY[]): boolean {
  if (points.length < 12) return false
  const b = ringBounds(points.map((p) => [p.x, p.y]))
  const w = b.maxX - b.minX
  const h = b.maxY - b.minY
  const diag = Math.hypot(w, h)
  if (diag < 80) return false
  let len = 0
  for (let i = 1; i < points.length; i++) len += Math.hypot(points[i]!.x - points[i - 1]!.x, points[i]!.y - points[i - 1]!.y)
  if (len < 2.5 * diag) return false
  const horizontal = w >= h
  // Count turns along the main axis, ignoring wobbles shorter than 15% of the scribble.
  const minRun = Math.max(20, 0.15 * (horizontal ? w : h))
  let reversals = 0
  let dir = 0
  let back = 0
  for (let i = 1; i < points.length; i++) {
    const d = horizontal ? points[i]!.x - points[i - 1]!.x : points[i]!.y - points[i - 1]!.y
    if (d === 0) continue
    const s = Math.sign(d)
    if (dir === 0) dir = s
    else if (s === dir) back = 0
    else if ((back += Math.abs(d)) >= minRun) {
      reversals++
      dir = s
      back = 0
    }
  }
  return reversals >= 5
}

/**
 * The strokes a scribble erases: those it touches that lie mostly (at least half their box)
 * within the scribble's box. Shape and pen strokes alike; items are never erased this way.
 */
export function scribbleTargets(points: readonly XY[], strokes: Iterable<CachedStroke>, radius: number): string[] {
  if (points.length < 2) return []
  const capsule = cutOutline({ radius, points: points.map((p) => ({ x: p.x, y: p.y })) })
  const box = ringBounds(capsule)
  const out: string[] = []
  for (const s of strokes) {
    if (!boundsOverlap(s.bounds, box)) continue
    const area = Math.max(1, (s.bounds.maxX - s.bounds.minX) * (s.bounds.maxY - s.bounds.minY))
    const ix = Math.max(0, Math.min(s.bounds.maxX, box.maxX) - Math.max(s.bounds.minX, box.minX))
    const iy = Math.max(0, Math.min(s.bounds.maxY, box.maxY) - Math.max(s.bounds.minY, box.minY))
    if ((ix * iy) / area < 0.5) continue
    if (shapeIntersects(s.shape, capsule)) out.push(s.key)
  }
  return out
}
