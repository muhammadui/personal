import type { StrokeV1 } from "@personal/core"
import { describe, expect, it } from "vitest"
import * as Y from "yjs"
import { addItem, addStroke, pageRenderModel, patchStrokes, type RenderItem } from "../page-doc"
import { penStroke } from "../test-ink"
import { ShapeCache, type CachedStroke } from "./cache"
import { hitItem, hitStroke, isScribble, lassoHits, liveSelection, pointInPolygon, scribbleTargets, selectionBounds } from "./select"

type XY = { x: number; y: number }

function line(x: number, y: number, len = 400): StrokeV1 {
  return { ...penStroke(x, y), points: Array.from({ length: 11 }, (_, i) => ({ x: x + (i * len) / 10, y, p: 0.5 })) }
}

function page() {
  const doc = new Y.Doc()
  const key = (s: StrokeV1) => {
    const r = addStroke(doc, s)
    if (!r.ok) throw new Error(r.message)
    return r.value
  }
  return { doc, key }
}

function shapes(doc: Y.Doc): { strokes: CachedStroke[]; items: RenderItem[] } {
  const model = pageRenderModel(doc)
  const cache = new ShapeCache()
  return { strokes: model.strokes.map((rs) => cache.get(rs)), items: model.items }
}

const rect = (x0: number, y0: number, x1: number, y1: number): XY[] => [
  { x: x0, y: y0 },
  { x: x1, y: y0 },
  { x: x1, y: y1 },
  { x: x0, y: y1 },
]

describe("lasso hit-testing", () => {
  it("point in polygon, including a concave lasso", () => {
    const l: XY[] = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 50, y: 40 }, { x: 0, y: 100 }]
    expect(pointInPolygon({ x: 10, y: 10 }, l)).toBe(true)
    expect(pointInPolygon({ x: 50, y: 80 }, l)).toBe(false) // in the notch
    expect(pointInPolygon({ x: 150, y: 10 }, l)).toBe(false)
  })

  it("picks strokes mostly inside the loop and items whose centre is inside", () => {
    const { doc, key } = page()
    const inside = key(line(100, 100))
    const half = key(line(800, 100, 800)) // only partly inside
    const outside = key(line(3000, 3000))
    const sticky = addItem(doc, { t: "sticky", x: 100, y: 400, w: 500, h: 500, z: "V", colour: "note-sand", text: "" })
    addItem(doc, { t: "text", x: 900, y: 400, w: 2000, h: 300, z: "W", text: "far" })
    const { strokes, items } = shapes(doc)
    const sel = lassoHits(rect(0, 0, 1200, 1000), strokes, items)
    expect(sel.strokes).toEqual([inside])
    expect(sel.strokes).not.toContain(half)
    expect(sel.strokes).not.toContain(outside)
    expect(sel.items).toEqual([sticky])
  })

  it("follows moved strokes (hit-tests the patched shape)", () => {
    const { doc, key } = page()
    const k = key(line(100, 100))
    patchStrokes(doc, [k], { affine: [1, 0, 0, 1, 5000, 0] })
    const { strokes, items } = shapes(doc)
    expect(lassoHits(rect(0, 0, 1000, 1000), strokes, items).strokes).toEqual([])
    expect(lassoHits(rect(5000, 0, 6000, 1000), strokes, items).strokes).toEqual([k])
  })

  it("a lasso with fewer than three points picks nothing", () => {
    const { doc, key } = page()
    key(line(0, 0))
    const { strokes, items } = shapes(doc)
    expect(lassoHits([{ x: 0, y: 0 }, { x: 100, y: 100 }], strokes, items)).toEqual({ strokes: [], items: [] })
  })

  it("taps hit the topmost stroke or item", () => {
    const { doc, key } = page()
    const low = key(line(0, 0))
    const high = key(line(0, 0))
    const a = addItem(doc, { t: "sticky", x: 0, y: 1000, w: 500, h: 500, z: "V", colour: "note-sand", text: "" })
    const b = addItem(doc, { t: "sticky", x: 200, y: 1200, w: 500, h: 500, z: "W", colour: "note-mint", text: "" })
    const { strokes, items } = shapes(doc)
    expect(hitStroke(strokes, { x: 200, y: 0 }, 20)).toBe(high)
    expect(hitStroke(strokes, { x: 200, y: 600 }, 20)).toBeNull()
    expect(low).not.toBe(high)
    expect(hitItem(items, { x: 300, y: 1300 })?.key).toBe(b)
    expect(hitItem(items, { x: 100, y: 1100 })?.key).toBe(a)
    expect(hitItem(items, { x: 5000, y: 5000 })).toBeNull()
  })

  it("selection bounds cover strokes and items; erased parts drop out of a selection", () => {
    const { doc, key } = page()
    const k = key(line(0, 0))
    const i = addItem(doc, { t: "sticky", x: 1000, y: 1000, w: 500, h: 500, z: "V", colour: "note-sand", text: "" })
    const { strokes, items } = shapes(doc)
    const b = selectionBounds({ strokes: [k], items: [i] }, strokes, items)!
    expect(b.maxX).toBe(1500)
    expect(b.maxY).toBe(1500)
    expect(b.minX).toBeLessThan(0)
    expect(selectionBounds({ strokes: [], items: [] }, strokes, items)).toBeNull()
    expect(liveSelection({ strokes: [k, "zzzzzzzzzz"], items: [i] }, strokes, items)).toEqual({ strokes: [k], items: [i] })
  })
})

describe("scribble to erase", () => {
  const scribble = (x: number, y: number, w: number, h: number, passes = 8): XY[] => {
    const out: XY[] = []
    for (let i = 0; i <= passes; i++) {
      const yy = y + (h * i) / passes
      out.push({ x: i % 2 ? x + w : x, y: yy }, { x: i % 2 ? x + w * 0.66 : x + w * 0.33, y: yy + h / passes / 2 })
    }
    return out
  }

  it("tells a scribble from writing and lines", () => {
    expect(isScribble(scribble(0, 0, 1000, 300))).toBe(true)
    expect(isScribble(line(0, 0, 2000).points)).toBe(false)
    const loops = Array.from({ length: 60 }, (_, i) => ({ x: i * 30 + Math.cos(i) * 40, y: Math.sin(i) * 60 }))
    expect(isScribble(loops)).toBe(false) // cursive-like: moves forward, few reversals
    expect(isScribble(scribble(0, 0, 30, 10))).toBe(false) // too small
  })

  it("erases the strokes it mostly covers, not the ones it grazes", () => {
    const { doc, key } = page()
    const under = key(line(100, 150, 600))
    const long = key(line(0, 2000, 8000))
    const s = scribble(0, 0, 1000, 300)
    s.push({ x: 500, y: 2000 }) // grazes the long line
    const { strokes } = shapes(doc)
    const hit = scribbleTargets(s, strokes, 30)
    expect(hit).toContain(under)
    expect(hit).not.toContain(long)
  })
})
