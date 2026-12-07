import { CURRENT_RENDER_VERSION, type StrokePoint, type StrokeV1 } from "@personal/core"

/**
 * Shape tidy-up and straight lines (R1-5). Hold the pen still at the end of a stroke and it snaps
 * to a line, rectangle, ellipse (circle), triangle or arrow; the Ruler tool draws straight lines.
 * Pure geometry on stroke points in units (1/20 pt), so the phone can use the same rules.
 *
 * The recogniser is a small heuristic, not a trained model:
 * - line: the path is nearly as long as the distance between its ends and stays close to it;
 * - closed shapes (the ends meet): the path is simplified (Ramer-Douglas-Peucker); 3 corners make
 *   a triangle, 4 a rectangle (squared up, following the drawing's tilt), anything rounder that
 *   fits an ellipse makes an ellipse (a circle when nearly round);
 * - arrow: a long first segment (the shaft) followed by a short zigzag near its end (the head).
 * Anything else stays as drawn.
 */

type XY = { x: number; y: number }

export type ShapeKind = "line" | "rect" | "ellipse" | "triangle" | "arrow"
export type RecognisedShape = { kind: ShapeKind; points: XY[]; closed: boolean }

const dist = (a: XY, b: XY) => Math.hypot(a.x - b.x, a.y - b.y)

export function pathLength(points: readonly XY[]): number {
  let n = 0
  for (let i = 1; i < points.length; i++) n += dist(points[i - 1]!, points[i]!)
  return n
}

function boundsOf(points: readonly XY[]) {
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const p of points) {
    if (p.x < minX) minX = p.x
    if (p.y < minY) minY = p.y
    if (p.x > maxX) maxX = p.x
    if (p.y > maxY) maxY = p.y
  }
  return { minX, minY, maxX, maxY, w: maxX - minX, h: maxY - minY }
}

/** Distance from p to the segment a-b. */
export function segmentDistance(p: XY, a: XY, b: XY): number {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const l2 = dx * dx + dy * dy
  if (l2 === 0) return dist(p, a)
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2))
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy))
}

/** Ramer-Douglas-Peucker simplification. */
export function simplify(points: readonly XY[], epsilon: number): XY[] {
  if (points.length <= 2) return points.slice()
  const keep = new Uint8Array(points.length)
  keep[0] = 1
  keep[points.length - 1] = 1
  const stack: [number, number][] = [[0, points.length - 1]]
  while (stack.length) {
    const [s, e] = stack.pop()!
    let best = -1
    let bestD = epsilon
    for (let i = s + 1; i < e; i++) {
      const d = segmentDistance(points[i]!, points[s]!, points[e]!)
      if (d > bestD) {
        bestD = d
        best = i
      }
    }
    if (best >= 0) {
      keep[best] = 1
      stack.push([s, best], [best, e])
    }
  }
  return points.filter((_, i) => keep[i])
}

/** The smallest drawing the recogniser looks at: 10 pt of path. */
const MIN_LENGTH = 200

/** Recognise a hand-drawn stroke as a shape, or null to keep it as drawn. */
export function recogniseShape(input: readonly XY[]): RecognisedShape | null {
  const pts: XY[] = []
  for (const p of input) if (!pts.length || dist(pts[pts.length - 1]!, p) > 0.5) pts.push({ x: p.x, y: p.y })
  if (pts.length < 2) return null
  const len = pathLength(pts)
  if (len < MIN_LENGTH) return null
  const start = pts[0]!
  const end = pts[pts.length - 1]!
  const gap = dist(start, end)
  const b = boundsOf(pts)
  const diag = Math.hypot(b.w, b.h)

  // A line: nearly straight from end to end.
  if (gap / len >= 0.9) {
    let dev = 0
    for (const p of pts) dev = Math.max(dev, segmentDistance(p, start, end))
    if (dev <= Math.max(0.07 * gap, 60)) return { kind: "line", points: [start, end], closed: false }
  }

  // Closed: the ends meet (relative to the size of the drawing).
  if (gap <= Math.max(0.22 * diag, 80) && len >= 2.2 * Math.max(b.w, b.h)) {
    const corners = closedCorners(pts, 0.085 * diag, 0.12 * diag)
    if (corners.length === 3) return { kind: "triangle", points: corners, closed: true }
    if (corners.length === 4) return { kind: "rect", points: squareUp(corners), closed: true }
    const fit = ellipseFit(pts, b)
    if (fit.error <= 0.17) return { kind: "ellipse", points: fit.points, closed: true }
    return null
  }

  // An arrow: a long shaft, then a short head drawn back and forth near its end.
  const simple = simplify(pts, Math.max(0.06 * diag, 30))
  if (simple.length >= 4) {
    const tail = simple[0]!
    const tip = simple[1]!
    const shaft = dist(tail, tip)
    if (shaft >= 0.55 * diag && shaft >= MIN_LENGTH) {
      const head = simple.slice(2)
      const near = head.every((p) => dist(p, tip) <= 0.45 * shaft)
      if (near && pathLength([tip, ...head]) >= 0.15 * shaft) return { kind: "arrow", points: [tail, tip], closed: false }
    }
  }
  return null
}

/** Corners of a closed drawing: simplified, with corners closer than `merge` joined. */
function closedCorners(pts: XY[], epsilon: number, merge: number): XY[] {
  // Start the loop at the point farthest from the start, so the start (often mid-edge) is not a corner by accident.
  let far = 0
  for (let i = 0; i < pts.length; i++) if (dist(pts[i]!, pts[0]!) > dist(pts[far]!, pts[0]!)) far = i
  const loop = [...pts.slice(far), ...pts.slice(0, far), pts[far]!]
  const simple = simplify(loop, epsilon)
  simple.pop() // the repeated first point
  const out: XY[] = []
  for (const p of simple) {
    const last = out[out.length - 1]
    if (last && dist(last, p) < merge) continue
    out.push(p)
  }
  if (out.length > 1 && dist(out[0]!, out[out.length - 1]!) < merge) out.pop()
  // Drop corners where the outline barely turns (a straight run with a wobble).
  return out.filter((p, i) => {
    const a = out[(i - 1 + out.length) % out.length]!
    const c = out[(i + 1) % out.length]!
    const v1 = Math.atan2(p.y - a.y, p.x - a.x)
    const v2 = Math.atan2(c.y - p.y, c.x - p.x)
    let turn = Math.abs(v2 - v1)
    if (turn > Math.PI) turn = 2 * Math.PI - turn
    return turn > (25 * Math.PI) / 180
  })
}

/** A rectangle through four rough corners: squared up along the drawing's own tilt (snapped to level within 8°). */
function squareUp(corners: XY[]): XY[] {
  const cx = corners.reduce((n, p) => n + p.x, 0) / 4
  const cy = corners.reduce((n, p) => n + p.y, 0) / 4
  // Tilt: the direction of the longest edge, folded into -45°..45°.
  let best = 0
  let angle = 0
  for (let i = 0; i < 4; i++) {
    const a = corners[i]!
    const c = corners[(i + 1) % 4]!
    const l = dist(a, c)
    if (l > best) {
      best = l
      angle = Math.atan2(c.y - a.y, c.x - a.x)
    }
  }
  while (angle > Math.PI / 4) angle -= Math.PI / 2
  while (angle < -Math.PI / 4) angle += Math.PI / 2
  if (Math.abs(angle) < (8 * Math.PI) / 180) angle = 0
  const cos = Math.cos(-angle)
  const sin = Math.sin(-angle)
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const p of corners) {
    const x = (p.x - cx) * cos - (p.y - cy) * sin
    const y = (p.x - cx) * sin + (p.y - cy) * cos
    minX = Math.min(minX, x)
    minY = Math.min(minY, y)
    maxX = Math.max(maxX, x)
    maxY = Math.max(maxY, y)
  }
  // Each side is the average of the two rough corners on it, not the outermost one.
  const xs = corners.map((p) => (p.x - cx) * cos - (p.y - cy) * sin).sort((a, b) => a - b)
  const ys = corners.map((p) => (p.x - cx) * sin + (p.y - cy) * cos).sort((a, b) => a - b)
  const l = (xs[0]! + xs[1]!) / 2
  const r = (xs[2]! + xs[3]!) / 2
  const t = (ys[0]! + ys[1]!) / 2
  const btm = (ys[2]! + ys[3]!) / 2
  const back = (x: number, y: number): XY => ({ x: Math.round(cx + x * Math.cos(angle) - y * Math.sin(angle)), y: Math.round(cy + x * Math.sin(angle) + y * Math.cos(angle)) })
  return [back(l, t), back(r, t), back(r, btm), back(l, btm)]
}

/** Fit an axis-aligned ellipse to the bounds; `error` is the mean relative distance from it. */
function ellipseFit(pts: XY[], b: ReturnType<typeof boundsOf>): { error: number; points: XY[] } {
  const cx = (b.minX + b.maxX) / 2
  const cy = (b.minY + b.maxY) / 2
  let rx = b.w / 2
  let ry = b.h / 2
  if (rx <= 0 || ry <= 0) return { error: Infinity, points: [] }
  let error = 0
  for (const p of pts) error += Math.abs(Math.hypot((p.x - cx) / rx, (p.y - cy) / ry) - 1)
  error /= pts.length
  // Nearly round: make it a circle.
  if (Math.abs(rx - ry) / Math.max(rx, ry) < 0.12) rx = ry = (rx + ry) / 2
  return { error, points: ellipsePoints(cx, cy, rx, ry) }
}

export function ellipsePoints(cx: number, cy: number, rx: number, ry: number): XY[] {
  const perimeter = Math.PI * (3 * (rx + ry) - Math.sqrt((3 * rx + ry) * (rx + 3 * ry)))
  const n = Math.max(24, Math.min(96, Math.round(perimeter / 100)))
  const out: XY[] = []
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 - Math.PI / 2
    out.push({ x: Math.round(cx + Math.cos(a) * rx), y: Math.round(cy + Math.sin(a) * ry) })
  }
  return out
}

/** Extra points along each straight edge, so the even shape outline keeps its width into the corners. */
export function densify(points: readonly XY[], closed: boolean, step: number): XY[] {
  const out: XY[] = []
  const n = points.length
  const edges = closed ? n : n - 1
  for (let i = 0; i < edges; i++) {
    const a = points[i]!
    const b = points[(i + 1) % n]!
    const parts = Math.max(1, Math.ceil(dist(a, b) / step))
    for (let k = 0; k < parts; k++) out.push({ x: Math.round(a.x + ((b.x - a.x) * k) / parts), y: Math.round(a.y + ((b.y - a.y) * k) / parts) })
  }
  if (!closed && n) out.push({ x: Math.round(points[n - 1]!.x), y: Math.round(points[n - 1]!.y) })
  return out
}

const TOOL_FOR: Record<ShapeKind, StrokeV1["tool"]> = { line: "line", rect: "rect", ellipse: "ellipse", triangle: "polyline", arrow: "arrow" }

/**
 * The stored stroke for a recognised shape, in the style of the stroke it replaces (colour,
 * width, opacity, time). Shape strokes have no pressure; straight edges are densified.
 */
export function shapeStroke(shape: RecognisedShape, like: StrokeV1): StrokeV1 {
  const step = Math.max(60, like.width)
  const pts = shape.kind === "ellipse" ? shape.points : shape.kind === "arrow" ? densify(shape.points, false, step) : densify(shape.points, shape.closed, step)
  const points: StrokePoint[] = pts.map((p) => ({ x: Math.round(p.x), y: Math.round(p.y) }))
  return { ...like, tool: TOOL_FOR[shape.kind], renderVersion: CURRENT_RENDER_VERSION, closed: shape.closed, pressure: false, time: false, points }
}

/** Snap the end of a straight line to the nearest `stepDeg` angle (Shift with the Ruler). */
export function snapAngle(from: XY, to: XY, stepDeg = 15): XY {
  const l = dist(from, to)
  if (l === 0) return { ...to }
  const step = (stepDeg * Math.PI) / 180
  const a = Math.round(Math.atan2(to.y - from.y, to.x - from.x) / step) * step
  return { x: Math.round(from.x + Math.cos(a) * l), y: Math.round(from.y + Math.sin(a) * l) }
}

/** A straight line stroke from `from` to `to` (the Ruler tool). */
export function lineStroke(from: XY, to: XY, like: StrokeV1): StrokeV1 {
  return shapeStroke({ kind: "line", points: [from, to], closed: false }, like)
}
