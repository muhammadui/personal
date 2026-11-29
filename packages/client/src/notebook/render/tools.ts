import {
  CURRENT_RENDER_VERSION,
  INK_EPOCH_MS,
  inkColourIndex,
  thinPoints,
  UNITS_PER_PT,
  type CutV1,
  type InkColourToken,
  type StrokePoint,
  type StrokeV1,
} from "@personal/core"
import type { RenderStroke } from "../page-doc"
import type { CachedStroke } from "./cache"
import { applyAffine, boundsOverlap, cutOutline, invertAffine, ringBounds, shapeIntersects, type Bounds } from "./outline"

/**
 * Pen tools (R1-2): the pen, the highlighter and the cut-based eraser, their colours and
 * thicknesses, pressure sensitivity, palm rejection, and turning pointer samples into a stored
 * stroke. Platform-neutral, so the phone canvas can use the same rules.
 */

export type InkTool = "pen" | "highlighter" | "eraser"
/** "partial" cuts away only what the eraser touches (merge-safe cuts); "stroke" erases whole strokes. */
export type EraserMode = "partial" | "stroke"
export type Thickness = 1 | 2 | 3
export type Sensitivity = "low" | "medium" | "high"

export type ColourChoice = { token: InkColourToken; label: string }

/** The pen colours on offer: the five ink colours of the approved drawing design. */
export const PEN_COLOURS: readonly ColourChoice[] = [
  { token: "ink", label: "Ink" },
  { token: "ink-blue", label: "Blue" },
  { token: "ink-orange", label: "Orange" },
  { token: "ink-green", label: "Green" },
  { token: "ink-red", label: "Red" },
]

export const HIGHLIGHTER_COLOURS: readonly ColourChoice[] = [
  { token: "highlight-orange", label: "Orange" },
  { token: "highlight-green", label: "Green" },
  { token: "highlight-blue", label: "Blue" },
  { token: "highlight-pink", label: "Pink" },
]

export const THICKNESS_LABELS: Record<Thickness, string> = { 1: "Thin", 2: "Medium", 3: "Thick" }

/** Widths in points. */
export const PEN_WIDTH_PT: Record<Thickness, number> = { 1: 1.2, 2: 2.2, 3: 4 }
export const HIGHLIGHTER_WIDTH_PT: Record<Thickness, number> = { 1: 8, 2: 14, 3: 22 }
export const ERASER_RADIUS_PT: Record<Thickness, number> = { 1: 4, 2: 9, 3: 18 }
/** Highlighter ink opacity (of 255); it also blends with multiply. */
export const HIGHLIGHTER_OPACITY = 96

export function strokeWidthUnits(tool: Exclude<InkTool, "eraser">, thickness: Thickness): number {
  return Math.round((tool === "highlighter" ? HIGHLIGHTER_WIDTH_PT : PEN_WIDTH_PT)[thickness] * UNITS_PER_PT)
}

export function eraserRadiusUnits(thickness: Thickness): number {
  return Math.round(ERASER_RADIUS_PT[thickness] * UNITS_PER_PT)
}

/**
 * Pressure sensitivity: a curve applied to the pen's raw pressure before it is stored, so every
 * device draws the stroke the same way. High makes light touches thicker; low needs a firmer press.
 */
const SENSITIVITY_GAMMA: Record<Sensitivity, number> = { low: 1.6, medium: 1, high: 0.55 }

export function applySensitivity(pressure: number, sensitivity: Sensitivity): number {
  const p = Number.isFinite(pressure) ? Math.max(0, Math.min(1, pressure)) : 0.5
  return Math.pow(p, SENSITIVITY_GAMMA[sensitivity] ?? 1)
}

/**
 * Palm rejection. Once a pen has been used on this canvas, touches no longer draw (they scroll
 * the page instead), and a pen landing while a touch stroke is in progress replaces it (the palm
 * landed first). Only one pointer draws at a time.
 */
export class PalmRejection {
  private penSeen = false
  private active: { id: number; type: string } | null = null

  /** True once a pen was seen: fingers should scroll, not draw. */
  get fingersScroll(): boolean {
    return this.penSeen
  }

  /** A pointer went down. "start": begin a stroke; "replace": drop the current (touch) stroke and begin this one; "ignore". */
  down(id: number, type: string): "start" | "replace" | "ignore" {
    if (type === "pen") this.penSeen = true
    if (type === "touch" && this.penSeen) return "ignore"
    if (this.active) {
      if (type === "pen" && this.active.type === "touch") {
        this.active = { id, type }
        return "replace"
      }
      return "ignore"
    }
    this.active = { id, type }
    return "start"
  }

  /** Does this pointer own the current stroke? */
  owns(id: number): boolean {
    return this.active?.id === id
  }

  up(id: number): void {
    if (this.active?.id === id) this.active = null
  }

  reset(): void {
    this.active = null
  }
}

export type CaptureOptions = {
  tool: Exclude<InkTool, "eraser">
  colour: InkColourToken
  thickness: Thickness
  /** The pointer reports real pressure (a pen); mouse and touch strokes store none. */
  pressure: boolean
  sensitivity: Sensitivity
  /** Wall-clock ms when the stroke started (stored for audio sync only, never for conflicts). */
  startedAt: number
}

/** Collects one stroke's pointer samples (already in page units) and builds the StrokeV1. */
export class StrokeCapture {
  readonly points: StrokePoint[] = []
  private t0: number | null = null

  constructor(readonly opts: CaptureOptions) {}

  add(x: number, y: number, pressure: number, timeMs: number): void {
    if (this.t0 === null) this.t0 = timeMs
    const point: StrokePoint = { x: Math.round(x), y: Math.round(y), t: Math.max(0, Math.round(timeMs - this.t0)) }
    if (this.opts.pressure) point.p = applySensitivity(pressure, this.opts.sensitivity)
    const last = this.points[this.points.length - 1]
    if (last && last.x === point.x && last.y === point.y && last.p === point.p) return
    this.points.push(point)
  }

  /** The stroke as drawn so far (for the live preview). */
  preview(): StrokeV1 {
    return this.stroke(this.points)
  }

  /** The stroke to store: points thinned per the plan (0.25 pt, 4/255 pressure). Null when empty. */
  build(): StrokeV1 | null {
    if (this.points.length === 0) return null
    return this.stroke(thinPoints(this.points))
  }

  private stroke(points: StrokePoint[]): StrokeV1 {
    const o = this.opts
    const colour = inkColourIndex(o.colour)
    const last = points[points.length - 1]
    return {
      tool: o.tool,
      colour: colour >= 0 ? colour : 0,
      rgba: null,
      width: strokeWidthUnits(o.tool, o.thickness),
      opacity: o.tool === "highlighter" ? HIGHLIGHTER_OPACITY : 255,
      renderVersion: CURRENT_RENDER_VERSION,
      t0: Math.max(0, Math.round(o.startedAt - INK_EPOCH_MS)),
      durationMs: last?.t ?? 0,
      pressure: o.pressure,
      time: true,
      points,
    }
  }
}

type XY = { x: number; y: number }

/** Strokes (by key) that an eraser path touches. `strokes` are in z-order; bounds prefilter first. */
export function eraserHits(strokes: Iterable<CachedStroke>, path: readonly XY[], radius: number): string[] {
  if (path.length === 0) return []
  const capsule = cutOutline({ radius, points: path.map((p) => ({ x: p.x, y: p.y })) })
  const box = ringBounds(capsule)
  const out: string[] = []
  for (const s of strokes) {
    if (!boundsOverlap(s.bounds, box)) continue
    if (shapeIntersects(s.shape, capsule)) out.push(s.key)
  }
  return out
}

/** Bounds of a stroke's own (unpatched) points, padded by its width. */
function localBounds(rs: RenderStroke): Bounds {
  const pad = rs.stroke.width * (rs.patch?.widthScale ?? 1)
  const b = ringBounds(rs.stroke.points.map((p) => [p.x, p.y]))
  return { minX: b.minX - pad, minY: b.minY - pad, maxX: b.maxX + pad, maxY: b.maxY + pad }
}

/** Keep points at least `min` apart (and always the last), so long eraser drags stay small. */
function spaced(points: XY[], min: number): XY[] {
  if (points.length <= 2) return points
  const out = [points[0]!]
  for (let i = 1; i < points.length - 1; i++) {
    const last = out[out.length - 1]!
    if (Math.hypot(points[i]!.x - last.x, points[i]!.y - last.y) >= min) out.push(points[i]!)
  }
  out.push(points[points.length - 1]!)
  return out
}

/**
 * The cuts one eraser drag adds to a stroke: the path mapped into the stroke's own coordinates
 * (undoing its patch), split into runs that pass near the stroke, so a long drag elsewhere on
 * the page is not stored with every stroke it touched.
 */
export function cutsForStroke(rs: RenderStroke, path: readonly XY[], radius: number): CutV1[] {
  const inv = rs.patch ? invertAffine(rs.patch.affine) : null
  if (rs.patch && !inv) return []
  const scale = rs.patch ? Math.sqrt(Math.abs(rs.patch.affine[0] * rs.patch.affine[3] - rs.patch.affine[1] * rs.patch.affine[2])) : 1
  const r = Math.max(1, Math.round(radius / (scale || 1)))
  const local = path.map((p) => {
    if (!inv) return { x: p.x, y: p.y }
    const [x, y] = applyAffine(p.x, p.y, inv)
    return { x, y }
  })
  const box = localBounds(rs)
  const near = (a: XY, b: XY) => boundsOverlap({ minX: Math.min(a.x, b.x), minY: Math.min(a.y, b.y), maxX: Math.max(a.x, b.x), maxY: Math.max(a.y, b.y) }, box, r)
  const include = local.map((p, i) => {
    const prev = local[i - 1]
    const next = local[i + 1]
    return near(p, p) || (prev ? near(prev, p) : false) || (next ? near(p, next) : false)
  })
  const cuts: CutV1[] = []
  let run: XY[] = []
  const flush = () => {
    if (run.length) cuts.push({ radius: r, points: spaced(run, Math.max(1, r / 3)).slice(0, 2000).map((p) => ({ x: Math.round(p.x), y: Math.round(p.y) })) })
    run = []
  }
  local.forEach((p, i) => {
    if (include[i]) run.push(p)
    else flush()
  })
  flush()
  return cuts
}
