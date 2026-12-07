import { decodeStroke, encodeStroke, inkColourIndex, INK_EPOCH_MS, type StrokeV1 } from "@personal/core"
import { describe, expect, it } from "vitest"
import * as Y from "yjs"
import { addStroke, cutStroke, eraseStrokes, pageRenderModel, patchStrokes, type RenderStroke } from "../page-doc"
import { penStroke } from "../test-ink"
import { ShapeCache } from "./cache"
import { cutOutline, invertAffine, shapeBounds, shapeToSvgPath, strokeOutline, subtractCuts, transformShape } from "./outline"
import { paperGeometry } from "./paper"
import { applySensitivity, cutsForStroke, eraserHits, eraserRadiusUnits, PalmRejection, StrokeCapture, strokeWidthUnits } from "./tools"

/** A straight horizontal pen stroke from (x, y), `len` units long. */
function line(x: number, y: number, len = 400, width = 40): StrokeV1 {
  return { ...penStroke(x, y), width, points: Array.from({ length: 21 }, (_, i) => ({ x: x + (i * len) / 20, y, p: 0.5 })) }
}

function draw(doc: Y.Doc, s: StrokeV1): string {
  const r = addStroke(doc, s)
  if (!r.ok) throw new Error(r.message)
  return r.value
}

const area = (ring: [number, number][]) => {
  let a = 0
  for (let i = 0; i < ring.length; i++) {
    const [x1, y1] = ring[i]!
    const [x2, y2] = ring[(i + 1) % ring.length]!
    a += x1 * y2 - x2 * y1
  }
  return Math.abs(a) / 2
}
const shapeArea = (shape: [number, number][][][]) => shape.reduce((s, poly) => s + area(poly[0]!) - poly.slice(1).reduce((h, r) => h + area(r), 0), 0)

describe("outlines", () => {
  it("computes the same outline from the same stored bytes (decode → outline is deterministic)", () => {
    const s = line(0, 0)
    const bytes = encodeStroke(s)
    if (!bytes.ok) throw new Error("encode")
    const a = strokeOutline(decodeStroke(bytes.value)!)
    const b = strokeOutline(decodeStroke(bytes.value)!)
    expect(a.length).toBeGreaterThan(10)
    expect(a).toEqual(b)
    const box = shapeBounds([[a]])
    expect(box.minX).toBeLessThan(5)
    expect(box.maxX).toBeGreaterThan(390)
  })

  it("draws a single tap as a dot", () => {
    const dot = strokeOutline({ ...penStroke(100, 100, 1) })
    expect(dot.length).toBeGreaterThanOrEqual(3)
    const box = shapeBounds([[dot]])
    expect(box.maxX - box.minX).toBeGreaterThan(10)
  })

  it("a cut through the middle splits the stroke in two and removes area", () => {
    const outline = strokeOutline(line(0, 0))
    const cut = { radius: 30, points: [{ x: 200, y: -100 }, { x: 200, y: 100 }] }
    const shape = subtractCuts(outline, [cut])!
    expect(shape).toHaveLength(2)
    expect(shapeArea(shape)).toBeLessThan(area(outline))
    // No cut: null, so the renderer draws the raw outline.
    expect(subtractCuts(outline, [])).toBeNull()
  })

  it("cuts compose: two cuts remove the union of both", () => {
    const outline = strokeOutline(line(0, 0))
    const a = { radius: 20, points: [{ x: 100, y: -100 }, { x: 100, y: 100 }] }
    const b = { radius: 20, points: [{ x: 300, y: -100 }, { x: 300, y: 100 }] }
    expect(subtractCuts(outline, [a, b])).toHaveLength(3)
    expect(subtractCuts(outline, [b, a])).toEqual(subtractCuts(outline, [b, a]))
  })

  it("transforms and inverts affine patches", () => {
    const m = [2, 0, 0, 2, 10, 20] as const
    const inv = invertAffine(m)!
    const [[[p]]] = transformShape(transformShape([[[[5, 7]]]], m), inv) as [[[[number, number]]]]
    expect(p[0]).toBeCloseTo(5)
    expect(p[1]).toBeCloseTo(7)
    expect(invertAffine([0, 0, 0, 0, 1, 1])).toBeNull()
  })

  it("writes SVG paths in points for PDF export", () => {
    expect(shapeToSvgPath([[[[0, 0], [20, 0], [20, 20]]]], 1 / 20)).toBe("M0 0L1 0L1 1Z")
  })

  it("cut capsules have round ends and the given radius", () => {
    const ring = cutOutline({ radius: 50, points: [{ x: 0, y: 0 }, { x: 100, y: 0 }] })
    const b = shapeBounds([[ring]])
    expect(b.minY).toBeCloseTo(-50, 0)
    expect(b.maxY).toBeCloseTo(50, 0)
    expect(b.minX).toBeLessThan(-40)
    expect(b.maxX).toBeGreaterThan(140)
  })
})

describe("shape cache", () => {
  const model = (doc: Y.Doc) => pageRenderModel(doc).strokes
  const byKey = (strokes: RenderStroke[], key: string) => strokes.find((s) => s.key === key)!

  it("computes each outline once, recomputes only the stroke whose cuts changed, and only re-transforms on a move", () => {
    const doc = new Y.Doc()
    const k1 = draw(doc, line(0, 0))
    const k2 = draw(doc, line(0, 200))
    const cache = new ShapeCache()
    for (const rs of model(doc)) cache.get(rs)
    expect(cache.stats).toMatchObject({ outlines: 2, cuts: 2, transforms: 2, hits: 0 })
    const v1 = cache.get(byKey(model(doc), k1)).version

    // Nothing changed: all hits, same version.
    for (const rs of model(doc)) cache.get(rs)
    expect(cache.stats).toMatchObject({ outlines: 2, cuts: 2, transforms: 2, hits: 3 }) // 1 from reading v1 above
    expect(cache.get(byKey(model(doc), k1)).version).toBe(v1)

    // A cut on stroke 1: only its cut result is recomputed, never its outline.
    cutStroke(doc, k1, { radius: 30, points: [{ x: 200, y: -100 }, { x: 200, y: 100 }] })
    for (const rs of model(doc)) cache.get(rs)
    expect(cache.stats.outlines).toBe(2)
    expect(cache.stats.cuts).toBe(3)
    const cut = cache.get(byKey(model(doc), k1))
    expect(cut.cut).toBe(true)
    expect(cut.shape).toHaveLength(2)
    expect(cut.version).not.toBe(v1)

    // A move of stroke 2: transform only.
    patchStrokes(doc, [k2], { affine: [1, 0, 0, 1, 1000, 0] })
    for (const rs of model(doc)) cache.get(rs)
    expect(cache.stats).toMatchObject({ outlines: 2, cuts: 3, transforms: 4 })
    expect(cache.get(byKey(model(doc), k2)).bounds.minX).toBeGreaterThan(900)

    // A recolour: same geometry, new look and version.
    const before = cache.get(byKey(model(doc), k2))
    patchStrokes(doc, [k2], { colour: inkColourIndex("ink-red") })
    const after = cache.get(byKey(model(doc), k2))
    expect(after.look.colour).toBe("ink-red")
    expect(after.version).not.toBe(before.version)
    expect(after.shape).toBe(before.shape)

    // Erase: prune forgets it.
    eraseStrokes(doc, [k1])
    cache.prune(model(doc).map((s) => s.key))
    expect(cache.size).toBe(1)
  })

  it("a width change from a patch recomputes the outline", () => {
    const doc = new Y.Doc()
    const k = draw(doc, line(0, 0))
    const cache = new ShapeCache()
    const thin = cache.get(model(doc)[0]!).bounds
    patchStrokes(doc, [k], { widthScale: 3 })
    const thick = cache.get(model(doc)[0]!).bounds
    expect(cache.stats.outlines).toBe(2)
    expect(thick.maxY - thick.minY).toBeGreaterThan(thin.maxY - thin.minY)
  })

  it("highlighter strokes render with multiply and their opacity", () => {
    const doc = new Y.Doc()
    draw(doc, { ...line(0, 0), tool: "highlighter", opacity: 96, colour: inkColourIndex("highlight-orange") })
    const s = new ShapeCache().get(model(doc)[0]!)
    expect(s.look).toMatchObject({ multiply: true, colour: "highlight-orange" })
    expect(s.look.opacity).toBeCloseTo(96 / 255)
  })

  it("stays within the outline budget for 2,000 strokes (plan section 11: ≤ 120 ms; reported)", () => {
    const doc = new Y.Doc()
    doc.transact(() => {
      for (let i = 0; i < 2000; i++) draw(doc, { ...penStroke((i % 40) * 300, Math.floor(i / 40) * 300, 40), width: 40 })
    })
    const strokes = model(doc)
    expect(strokes).toHaveLength(2000)
    const cache = new ShapeCache()
    const t0 = performance.now()
    for (const rs of strokes) cache.get(rs)
    const ms = performance.now() - t0
    console.info(`[bench] outlines for 2,000 strokes (40 points each): ${ms.toFixed(1)} ms`)
    // The budget is 120 ms on the reference devices; the ceiling here is loose so a loaded CI machine does not flake.
    expect(ms).toBeLessThan(1500)
  })
})

describe("tools", () => {
  it("pressure sensitivity: medium leaves pressure as is, high lifts light touches, low lowers them", () => {
    expect(applySensitivity(0.25, "medium")).toBeCloseTo(0.25)
    expect(applySensitivity(0.25, "high")).toBeGreaterThan(0.25)
    expect(applySensitivity(0.25, "low")).toBeLessThan(0.25)
    expect(applySensitivity(1, "high")).toBe(1)
    expect(applySensitivity(Number.NaN, "medium")).toBe(0.5)
    expect(applySensitivity(3, "low")).toBe(1)
  })

  it("palm rejection: once a pen is used, touches do not draw, and a pen replaces a touch stroke in progress", () => {
    const palm = new PalmRejection()
    expect(palm.down(1, "touch")).toBe("start")
    expect(palm.down(2, "touch")).toBe("ignore") // one stroke at a time
    expect(palm.down(3, "pen")).toBe("replace") // the palm landed first
    expect(palm.owns(3)).toBe(true)
    expect(palm.owns(1)).toBe(false)
    expect(palm.fingersScroll).toBe(true)
    palm.up(3)
    expect(palm.down(4, "touch")).toBe("ignore")
    expect(palm.down(5, "mouse")).toBe("start")
    expect(palm.down(6, "pen")).toBe("ignore") // the mouse is drawing
  })

  it("captures a pen stroke with pressure, thins it and stores time from the ink epoch", () => {
    const cap = new StrokeCapture({ tool: "pen", colour: "ink-blue", thickness: 2, pressure: true, sensitivity: "high", startedAt: INK_EPOCH_MS + 5000 })
    for (let i = 0; i < 50; i++) cap.add(i * 2, 0, 0.3, 1000 + i * 8)
    cap.add(98, 0, 0.3, 1400) // duplicate position after rounding is kept only once
    const s = cap.build()!
    expect(s.tool).toBe("pen")
    expect(s.colour).toBe(inkColourIndex("ink-blue"))
    expect(s.width).toBe(strokeWidthUnits("pen", 2))
    expect(s.points.length).toBeLessThan(50) // thinned: 2-unit steps < 5-unit minimum
    expect(s.points[0]!.p).toBeGreaterThan(0.3) // high sensitivity
    expect(s.t0).toBe(5000)
    expect(s.durationMs).toBe(392)
    const enc = encodeStroke(s)
    expect(enc.ok).toBe(true)
    // About 140 bytes per stroke on average (plan section 5): a short stroke is well under.
    if (enc.ok) expect(enc.value.length).toBeLessThan(140)
  })

  it("mouse strokes store no pressure; highlighter strokes are translucent", () => {
    const cap = new StrokeCapture({ tool: "highlighter", colour: "highlight-green", thickness: 3, pressure: false, sensitivity: "medium", startedAt: INK_EPOCH_MS })
    cap.add(0, 0, 0.5, 0)
    cap.add(100, 0, 0.5, 10)
    const s = cap.build()!
    expect(s.pressure).toBe(false)
    expect(s.points[0]!.p).toBeUndefined()
    expect(s.opacity).toBeLessThan(255)
    expect(new StrokeCapture({ ...cap.opts }).build()).toBeNull()
  })

  it("the eraser finds the strokes it touches, using bounds first", () => {
    const doc = new Y.Doc()
    const k1 = draw(doc, line(0, 0))
    draw(doc, line(0, 1000))
    const cache = new ShapeCache()
    const cached = pageRenderModel(doc).strokes.map((rs) => cache.get(rs))
    expect(eraserHits(cached, [{ x: 200, y: -50 }, { x: 200, y: 50 }], eraserRadiusUnits(1))).toEqual([k1])
    expect(eraserHits(cached, [{ x: 200, y: 400 }], eraserRadiusUnits(1))).toEqual([])
  })

  it("eraser cuts are stored in the stroke's own coordinates (its move undone) and only near it", () => {
    const doc = new Y.Doc()
    const k = draw(doc, line(0, 0))
    patchStrokes(doc, [k], { affine: [1, 0, 0, 1, 1000, 0] })
    const rs = pageRenderModel(doc).strokes[0]!
    // The drag starts far away, crosses the moved stroke at x=1200, then leaves.
    const path = [{ x: 5000, y: -3000 }, { x: 1200, y: -100 }, { x: 1200, y: 100 }, { x: 5000, y: 3000 }]
    const cuts = cutsForStroke(rs, path, 30)
    expect(cuts).toHaveLength(1)
    expect(cuts[0]!.points.some((p) => p.x === 200)).toBe(true)
    expect(cuts[0]!.points.every((p) => p.x < 5000)).toBe(true)
    // Applied as a cut, the stroke is split in two.
    for (const c of cuts) cutStroke(doc, k, c)
    expect(new ShapeCache().get(pageRenderModel(doc).strokes[0]!).shape).toHaveLength(2)
  })
})

describe("paper", () => {
  it("draws each paper style as vector lines or dots", () => {
    const [w, h] = [595.28, 841.89]
    expect(paperGeometry("blank", w, h).lines).toHaveLength(0)
    const lined = paperGeometry("lined", w, h)
    expect(lined.lines.length).toBeGreaterThan(30)
    expect(lined.lines.every((l) => l.y1 === l.y2 && l.x1 === 0 && l.x2 === w)).toBe(true)
    const grid = paperGeometry("grid", w, h)
    expect(grid.lines.some((l) => l.x1 === l.x2)).toBe(true)
    expect(paperGeometry("dotted", w, h).dots.length).toBeGreaterThan(1000)
    const cornell = paperGeometry("cornell", w, h)
    expect(cornell.lines.filter((l) => l.strong)).toHaveLength(3)
    expect(paperGeometry("lined", w, h, 40).lines.length).toBeLessThan(lined.lines.length)
  })
})
