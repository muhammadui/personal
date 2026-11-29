import { CURRENT_RENDER_VERSION, INK_RENDER_OPTIONS, type Affine, type CutV1, type OutlineOptions, type StrokeV1 } from "@personal/core"
import { getStroke } from "perfect-freehand"
import polygonClipping from "polygon-clipping"

/**
 * Stroke geometry for every renderer (docs/plans/notebooks-data-model.md sections 4-5): the
 * outline comes from the stored input points through perfect-freehand (pinned version) with the
 * stroke's frozen INK_RENDER_OPTIONS, then every cut (eraser capsule) is subtracted with
 * polygon-clipping, then the patch transform is applied. Canvas, PDF and (later) Skia all draw
 * the result, so they show the same ink. All coordinates are in units (1/20 pt).
 */

export type Point = [number, number]
/** A closed ring (first point not repeated). */
export type Ring = Point[]
/** One polygon: outer ring, then holes. */
export type Polygon = Ring[]
/** Several polygons (a cut can split a stroke in two). */
export type Shape = Polygon[]
export type Bounds = { minX: number; minY: number; maxX: number; maxY: number }

export const EMPTY_BOUNDS: Bounds = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity }

type ToolName = keyof (typeof INK_RENDER_OPTIONS)[1]

/** The outline options for a stroke. Unknown (future) render versions fall back to the current one; shape tools use the pen's. */
export function outlineOptions(stroke: Pick<StrokeV1, "tool" | "renderVersion">): OutlineOptions {
  const table = INK_RENDER_OPTIONS[stroke.renderVersion] ?? INK_RENDER_OPTIONS[CURRENT_RENDER_VERSION]!
  const tool: ToolName = stroke.tool === "pencil" || stroke.tool === "highlighter" || stroke.tool === "marker" ? stroke.tool : "pen"
  return table[tool]
}

/**
 * The perfect-freehand outline of a stroke, in stroke-local units. `widthScale` comes from a
 * patch; `last` is false only for the stroke still being drawn.
 */
export function strokeOutline(stroke: StrokeV1, widthScale = 1, last = true): Ring {
  const opts = outlineOptions(stroke)
  const input = stroke.points.map((p) => (stroke.pressure ? [p.x, p.y, p.p ?? 0.5] : [p.x, p.y]))
  const size = Math.max(1, stroke.width * (widthScale > 0 ? widthScale : 1))
  const ring = getStroke(input, {
    size,
    thinning: opts.thinning,
    smoothing: opts.smoothing,
    streamline: opts.streamline,
    simulatePressure: opts.simulatePressure,
    last,
  }) as Point[]
  if (ring.length >= 3) return ring
  // A single tap: perfect-freehand gives a dot only for some inputs; draw a round dot ourselves.
  const p = stroke.points[0]
  return p ? circle(p.x, p.y, size / 2) : []
}

function circle(cx: number, cy: number, r: number, steps = 16): Ring {
  const out: Ring = []
  for (let i = 0; i < steps; i++) {
    const a = (i / steps) * Math.PI * 2
    out.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r])
  }
  return out
}

/** The area one cut removes: a capsule of `radius` along its path (round ends). */
export function cutOutline(cut: CutV1): Ring {
  const r = Math.max(1, cut.radius)
  if (cut.points.length === 1) return circle(cut.points[0]!.x, cut.points[0]!.y, r)
  const ring = getStroke(
    cut.points.map((p) => [p.x, p.y]),
    { size: r * 2, thinning: 0, smoothing: 0, streamline: 0, simulatePressure: false, last: true },
  ) as Point[]
  return ring.length >= 3 ? ring : circle(cut.points[0]!.x, cut.points[0]!.y, r)
}

const closed = (ring: Ring): Ring => (ring.length ? [...ring, ring[0]!] : ring)
const open = (ring: Ring): Ring => {
  const a = ring[0]
  const b = ring[ring.length - 1]
  return a && b && a[0] === b[0] && a[1] === b[1] ? ring.slice(0, -1) : ring
}

/** Normalise polygon-clipping output to rings without the repeated closing point. */
function fromClipping(mp: polygonClipping.MultiPolygon): Shape {
  return mp.map((poly) => poly.map((ring) => open(ring as Ring)))
}

/** Outline minus every cut. Returns null when nothing is cut (draw the raw outline, nonzero fill). */
export function subtractCuts(outline: Ring, cuts: readonly CutV1[]): Shape | null {
  if (cuts.length === 0 || outline.length < 3) return null
  const clips = cuts.map((c) => [closed(cutOutline(c))] as polygonClipping.Polygon)
  try {
    return fromClipping(polygonClipping.difference([closed(outline)] as polygonClipping.Polygon, ...clips))
  } catch {
    // polygon-clipping can fail on degenerate input; showing the uncut stroke beats losing it.
    return null
  }
}

export function applyAffine(x: number, y: number, m: Affine): Point {
  return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]
}

export function isIdentity(m: Affine | null | undefined): boolean {
  return !m || (m[0] === 1 && m[1] === 0 && m[2] === 0 && m[3] === 1 && m[4] === 0 && m[5] === 0)
}

/** The inverse transform, or null when it cannot be inverted. */
export function invertAffine(m: Affine): Affine | null {
  const [a, b, c, d, e, f] = m
  const det = a * d - b * c
  if (!Number.isFinite(det) || Math.abs(det) < 1e-12) return null
  return [d / det, -b / det, -c / det, a / det, (c * f - d * e) / det, (b * e - a * f) / det]
}

export function transformShape(shape: Shape, m: Affine | null | undefined): Shape {
  if (isIdentity(m)) return shape
  return shape.map((poly) => poly.map((ring) => ring.map(([x, y]) => applyAffine(x, y, m!))))
}

export function ringBounds(ring: Ring, into: Bounds = { ...EMPTY_BOUNDS }): Bounds {
  for (const [x, y] of ring) {
    if (x < into.minX) into.minX = x
    if (y < into.minY) into.minY = y
    if (x > into.maxX) into.maxX = x
    if (y > into.maxY) into.maxY = y
  }
  return into
}

export function shapeBounds(shape: Shape): Bounds {
  const b = { ...EMPTY_BOUNDS }
  for (const poly of shape) if (poly[0]) ringBounds(poly[0], b)
  return b
}

export function boundsOverlap(a: Bounds, b: Bounds, pad = 0): boolean {
  return a.minX - pad <= b.maxX && b.minX - pad <= a.maxX && a.minY - pad <= b.maxY && b.minY - pad <= a.maxY
}

/** Does the shape overlap the given polygon ring? Used by the eraser. */
export function shapeIntersects(shape: Shape, ring: Ring): boolean {
  if (ring.length < 3 || shape.length === 0) return false
  try {
    const hit = polygonClipping.intersection(shape.map((poly) => poly.map(closed)) as polygonClipping.MultiPolygon, [closed(ring)] as polygonClipping.Polygon)
    return hit.length > 0
  } catch {
    return false
  }
}

/** An SVG path for a shape (one subpath per ring), for PDF export and tests. */
export function shapeToSvgPath(shape: Shape, scale = 1): string {
  const f = (n: number) => String(Math.round(n * scale * 100) / 100)
  let d = ""
  for (const poly of shape) {
    for (const ring of poly) {
      if (ring.length < 3) continue
      d += `M${f(ring[0]![0])} ${f(ring[0]![1])}`
      for (let i = 1; i < ring.length; i++) d += `L${f(ring[i]![0])} ${f(ring[i]![1])}`
      d += "Z"
    }
  }
  return d
}
