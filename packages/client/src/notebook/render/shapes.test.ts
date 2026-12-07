import { decodeStroke, encodeStroke } from "@personal/core"
import { describe, expect, it } from "vitest"
import { penStroke } from "../test-ink"
import { ShapeCache } from "./cache"
import { arrowHead, strokeOutlines } from "./outline"
import { densify, lineStroke, recogniseShape, shapeStroke, simplify, snapAngle } from "./shapes"

type XY = { x: number; y: number }

/** A deterministic wobble, like a hand: ±amp units. */
const wobble = (i: number, amp: number) => Math.round(Math.sin(i * 1.7) * amp + Math.cos(i * 0.6) * amp * 0.5)

/** Points along a polyline (closed back to the start when `close`), `step` units apart, with a wobble. */
function handDrawn(corners: XY[], close: boolean, step = 40, amp = 12): XY[] {
  const path = close ? [...corners, corners[0]!] : corners
  const out: XY[] = []
  let i = 0
  for (let s = 0; s < path.length - 1; s++) {
    const a = path[s]!
    const b = path[s + 1]!
    const n = Math.max(1, Math.round(Math.hypot(b.x - a.x, b.y - a.y) / step))
    for (let k = 0; k < n; k++, i++) out.push({ x: a.x + ((b.x - a.x) * k) / n + wobble(i, amp), y: a.y + ((b.y - a.y) * k) / n + wobble(i + 3, amp) })
  }
  out.push({ ...path[path.length - 1]! })
  return out
}

function circle(cx: number, cy: number, r: number, amp = 15, n = 60, overshoot = 0.05): XY[] {
  const out: XY[] = []
  for (let i = 0; i <= n * (1 + overshoot); i++) {
    const a = (i / n) * Math.PI * 2
    const rr = r + wobble(i, amp)
    out.push({ x: cx + Math.cos(a) * rr, y: cy + Math.sin(a) * rr })
  }
  return out
}

describe("shape recogniser", () => {
  it("snaps a nearly straight stroke to a line between its ends", () => {
    const pts = handDrawn([{ x: 0, y: 0 }, { x: 2000, y: 150 }], false, 40, 10)
    const s = recogniseShape(pts)
    expect(s?.kind).toBe("line")
    expect(s?.points).toEqual([pts[0], pts[pts.length - 1]])
  })

  it("recognises a rectangle and squares it up", () => {
    const s = recogniseShape(handDrawn([{ x: 0, y: 0 }, { x: 2000, y: 0 }, { x: 2000, y: 1200 }, { x: 0, y: 1200 }], true))
    expect(s?.kind).toBe("rect")
    expect(s?.closed).toBe(true)
    const [a, b, c, d] = s!.points
    // Level (snapped within 8°) and square-cornered: opposite sides equal, edges horizontal and vertical.
    expect(Math.abs(a!.y - b!.y)).toBeLessThanOrEqual(1)
    expect(Math.abs(c!.y - d!.y)).toBeLessThanOrEqual(1)
    expect(Math.abs(a!.x - d!.x)).toBeLessThanOrEqual(1)
    expect(Math.abs(b!.x - c!.x)).toBeLessThanOrEqual(1)
    expect(Math.abs(b!.x - a!.x - 2000)).toBeLessThan(80)
    expect(Math.abs(d!.y - a!.y - 1200)).toBeLessThan(80)
  })

  it("keeps a tilted rectangle's tilt", () => {
    const t = (20 * Math.PI) / 180
    const rot = (x: number, y: number) => ({ x: x * Math.cos(t) - y * Math.sin(t), y: x * Math.sin(t) + y * Math.cos(t) })
    const s = recogniseShape(handDrawn([rot(0, 0), rot(2000, 0), rot(2000, 1000), rot(0, 1000)], true, 40, 8))
    expect(s?.kind).toBe("rect")
    const [a, b] = s!.points
    const angle = (Math.atan2(b!.y - a!.y, b!.x - a!.x) * 180) / Math.PI
    expect(Math.abs(Math.abs(angle) - 20) < 4 || Math.abs(Math.abs(angle) - 70) < 4).toBe(true)
  })

  it("recognises a triangle", () => {
    const s = recogniseShape(handDrawn([{ x: 1000, y: 0 }, { x: 2000, y: 1600 }, { x: 0, y: 1600 }], true))
    expect(s?.kind).toBe("triangle")
    expect(s?.points).toHaveLength(3)
  })

  it("recognises an ellipse and a circle", () => {
    const ellipse: XY[] = []
    for (let i = 0; i <= 64; i++) {
      const a = (i / 60) * Math.PI * 2
      ellipse.push({ x: 1500 * Math.cos(a) + wobble(i, 20), y: 700 * Math.sin(a) + wobble(i + 1, 20) })
    }
    const e = recogniseShape(ellipse)
    expect(e?.kind).toBe("ellipse")
    const c = recogniseShape(circle(0, 0, 1000))
    expect(c?.kind).toBe("ellipse")
    // Nearly round becomes a true circle.
    const xs = c!.points.map((p) => p.x)
    const ys = c!.points.map((p) => p.y)
    const w = Math.max(...xs) - Math.min(...xs)
    const h = Math.max(...ys) - Math.min(...ys)
    expect(Math.abs(w - h)).toBeLessThanOrEqual(4)
  })

  it("recognises an arrow drawn in one stroke (shaft, then the head)", () => {
    const tip = { x: 3000, y: 0 }
    const pts = handDrawn([{ x: 0, y: 0 }, tip, { x: 2650, y: -300 }, tip, { x: 2650, y: 300 }], false, 40, 6)
    const s = recogniseShape(pts)
    expect(s?.kind).toBe("arrow")
    expect(s!.points[0]).toEqual(pts[0])
    expect(Math.hypot(s!.points[1]!.x - tip.x, s!.points[1]!.y - tip.y)).toBeLessThan(120)
  })

  it("leaves handwriting, squiggles and tiny marks as drawn", () => {
    const zigzag: XY[] = Array.from({ length: 40 }, (_, i) => ({ x: i * 60, y: i % 2 ? 300 : 0 }))
    expect(recogniseShape(zigzag)).toBeNull()
    const spiral: XY[] = Array.from({ length: 120 }, (_, i) => ({ x: Math.cos(i / 6) * i * 10, y: Math.sin(i / 6) * i * 10 }))
    expect(recogniseShape(spiral)).toBeNull()
    expect(recogniseShape([{ x: 0, y: 0 }, { x: 40, y: 10 }])).toBeNull()
    expect(recogniseShape([])).toBeNull()
  })

  it("simplify keeps corners and drops the wobble", () => {
    const pts = handDrawn([{ x: 0, y: 0 }, { x: 1000, y: 0 }, { x: 1000, y: 1000 }], false, 20, 4)
    expect(simplify(pts, 60)).toHaveLength(3)
  })
})

describe("shape strokes", () => {
  const like = penStroke(0, 0)

  it("are stored as even, pressure-free strokes of the right tool, and round-trip the codec", () => {
    const rect = shapeStroke({ kind: "rect", closed: true, points: [{ x: 0, y: 0 }, { x: 2000, y: 0 }, { x: 2000, y: 1000 }, { x: 0, y: 1000 }] }, like)
    expect(rect.tool).toBe("rect")
    expect(rect.closed).toBe(true)
    expect(rect.pressure).toBe(false)
    expect(rect.points.length).toBeGreaterThan(4) // densified edges
    const enc = encodeStroke(rect)
    expect(enc.ok).toBe(true)
    if (enc.ok) expect(decodeStroke(enc.value)).toMatchObject({ tool: "rect", closed: true })
    const tri = shapeStroke({ kind: "triangle", closed: true, points: [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 50, y: 90 }] }, like)
    expect(tri.tool).toBe("polyline")
  })

  it("draw an arrow as a shaft and a head", () => {
    const arrow = shapeStroke({ kind: "arrow", closed: false, points: [{ x: 0, y: 0 }, { x: 2000, y: 0 }] }, like)
    expect(strokeOutlines(arrow)).toHaveLength(2)
    const head = arrowHead(arrow)!
    expect(head[1]).toEqual([2000, 0])
    expect(head[0]![0]).toBeLessThan(2000) // barbs point back along the shaft
    const s = new ShapeCache().get({ key: "000001aaaa", stroke: arrow, patch: null, cuts: [] })
    expect(s.shape).toHaveLength(2)
    expect(s.bounds.maxX).toBeGreaterThanOrEqual(2000)
  })

  it("a closed shape's outline goes all the way round", () => {
    const rect = shapeStroke({ kind: "rect", closed: true, points: [{ x: 0, y: 0 }, { x: 2000, y: 0 }, { x: 2000, y: 1000 }, { x: 0, y: 1000 }] }, like)
    const [ring] = strokeOutlines(rect)
    const xs = ring!.map((p) => p[0])
    const ys = ring!.map((p) => p[1])
    expect(Math.min(...xs)).toBeLessThan(0)
    expect(Math.max(...xs)).toBeGreaterThan(2000)
    expect(Math.min(...ys)).toBeLessThan(0)
    expect(Math.max(...ys)).toBeGreaterThan(1000)
  })

  it("the ruler snaps to 15° steps and makes a straight line", () => {
    expect(snapAngle({ x: 0, y: 0 }, { x: 1000, y: 30 })).toEqual({ x: 1000, y: 0 })
    const p = snapAngle({ x: 0, y: 0 }, { x: 1000, y: 950 })
    expect(p.x).toBe(p.y)
    const l = lineStroke({ x: 0, y: 0 }, { x: 1000, y: 0 }, like)
    expect(l.tool).toBe("line")
    expect(l.points[0]).toEqual({ x: 0, y: 0 })
    expect(l.points[l.points.length - 1]).toEqual({ x: 1000, y: 0 })
    expect(densify([{ x: 0, y: 0 }, { x: 100, y: 0 }], false, 25)).toHaveLength(5)
  })
})
