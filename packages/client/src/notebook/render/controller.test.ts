import { UNITS_PER_PT, type StrokeV1 } from "@personal/core"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import * as Y from "yjs"
import { getClipboard } from "../clipboard"
import { A4 } from "../notebook"
import { addItem, addStroke, createPageUndoManager, pageRenderModel, topItemZ } from "../page-doc"
import { DEFAULT_PEN, parsePenState, type PenState } from "../pen-state"
import { newSticky } from "../items"
import { penStroke } from "../test-ink"
import { CanvasController, PAGE_MARGIN, SNAP_MS, type CanvasPointer, type ControllerHost, type PageLike } from "./controller"

type Setup = { doc: Y.Doc; pen: PenState; page: PageLike & { id: string }; edits: string[]; errors: string[]; c: CanvasController }

function setup(opts: { endless?: boolean; pen?: Partial<PenState>; doc?: Y.Doc } = {}): Setup {
  const s = {
    doc: opts.doc ?? new Y.Doc(),
    pen: { ...DEFAULT_PEN, shapeSnap: false, ...opts.pen },
    page: { id: "page-1", paper: "lined", paper_spacing_pt: null, paper_colour: null, width_pt: opts.endless ? null : A4.width_pt, height_pt: opts.endless ? null : A4.height_pt },
    edits: [] as string[],
    errors: [] as string[],
  } as Omit<Setup, "c">
  const host: ControllerHost = {
    doc: () => s.doc,
    page: () => s.page,
    pen: () => s.pen,
    setPen: (change) => {
      s.pen = { ...s.pen, ...change }
    },
    onError: (m) => s.errors.push(m),
    startEdit: (k) => s.edits.push(k),
    changed: () => {},
  }
  const c = new CanvasController(host)
  c.setSize(400, 700)
  return Object.assign(s, { c })
}

let t = 0
const P = (id: number, x: number, y: number, type: CanvasPointer["type"] = "touch", pressure = 0.5): CanvasPointer => ({ id, x, y, type, pressure, time: (t += 8) })

/** A pointer drag through the given screen points. */
function drag(c: CanvasController, pts: [number, number][], type: CanvasPointer["type"] = "touch", id = 1, pressure = 0.5) {
  c.down(P(id, pts[0]![0], pts[0]![1], type, pressure))
  for (const [x, y] of pts.slice(1)) c.move(P(id, x, y, type, pressure))
  const last = pts[pts.length - 1]!
  c.up(P(id, last[0], last[1], type, pressure))
}

const strokes = (doc: Y.Doc) => pageRenderModel(doc).strokes

describe("CanvasController: view", () => {
  it("fits a notebook page to the width, with a margin, and keeps the page on screen", () => {
    const { c } = setup()
    expect(c.view.zoom).toBeCloseTo((400 - 2 * PAGE_MARGIN) / A4.width_pt)
    expect(c.view.x).toBeCloseTo(-PAGE_MARGIN / c.view.zoom)
    // Cannot zoom out past the fitted width, nor pan the page away.
    c.zoomBy(0.5)
    expect(c.view.zoom).toBeCloseTo((400 - 2 * PAGE_MARGIN) / A4.width_pt)
    c.setView({ ...c.view, y: -5000 })
    expect(c.view.y).toBeCloseTo(-PAGE_MARGIN / c.view.zoom)
    c.zoomBy(3)
    c.setView({ ...c.view, x: 99_999 })
    expect(c.toScreen({ x: A4.width_pt * UNITS_PER_PT, y: 0 }).x).toBeCloseTo(400 - PAGE_MARGIN)
  })

  it("opens a new whiteboard with its origin in the middle, or where it was last looked at", () => {
    const a = setup({ endless: true })
    expect(a.c.toScreen({ x: 0, y: 0 })).toEqual({ x: 200, y: 350 })
    const b = setup({ endless: true })
    const fresh = new CanvasController({ doc: () => b.doc, page: () => b.page, pen: () => b.pen, setPen: () => {}, onError: () => {}, startEdit: () => {}, changed: () => {} })
    fresh.setSize(400, 700, { x: 10, y: 20, zoom: 2 })
    expect(fresh.view).toEqual({ x: 10, y: 20, zoom: 2 })
  })

  it("pinches to zoom about the fingers' midpoint and never draws with two fingers", () => {
    const { c, doc } = setup({ endless: true })
    c.down(P(1, 100, 100))
    c.move(P(1, 110, 100))
    const under = c.toUnits({ x: 155, y: 100 })
    c.down(P(2, 200, 100))
    c.move(P(2, 300, 100)) // distance 90 → 190
    c.up(P(1, 110, 100))
    c.up(P(2, 300, 100))
    expect(c.view.zoom).toBeCloseTo(190 / 90)
    // The point that was under the starting midpoint is under the new midpoint (205, 100).
    const now = c.toScreen(under)
    expect(now.x).toBeCloseTo(205, 0)
    expect(strokes(doc)).toHaveLength(0)
  })
})

describe("CanvasController: pens", () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it("draws a stroke from a finger into the page doc, as one undo step", () => {
    const { c, doc } = setup()
    const um = createPageUndoManager(doc)
    drag(c, [
      [50, 50],
      [80, 60],
      [120, 70],
    ])
    const list = strokes(doc)
    expect(list).toHaveLength(1)
    expect(list[0]!.stroke.tool).toBe("pen")
    expect(list[0]!.stroke.pressure).toBe(false)
    // Screen → units through the view.
    const first = list[0]!.stroke.points[0]!
    expect(first).toMatchObject(c.toUnits({ x: 50, y: 50 }))
    um.undo()
    expect(strokes(doc)).toHaveLength(0)
  })

  it("stores pressure only from a pen, curved by the sensitivity", () => {
    const { c, doc } = setup({ pen: { sensitivity: "high" } })
    drag(
      c,
      [
        [50, 50],
        [90, 50],
        [130, 50],
      ],
      "pen",
      7,
      0.25,
    )
    const s = strokes(doc)[0]!.stroke
    expect(s.pressure).toBe(true)
    expect(s.points[0]!.p).toBeCloseTo(Math.pow(0.25, 0.55), 1)
  })

  it("palm rejection: after a pen is used, a finger pans instead of drawing, and a pen replaces a palm stroke", () => {
    const { c, doc } = setup({ endless: true })
    drag(
      c,
      [
        [10, 10],
        [60, 10],
      ],
      "pen",
      1,
    )
    expect(strokes(doc)).toHaveLength(1)
    const before = { ...c.view }
    drag(c, [
      [100, 100],
      [140, 160],
    ])
    expect(strokes(doc)).toHaveLength(1)
    expect(c.view.x).toBeCloseTo(before.x - 40)
    expect(c.view.y).toBeCloseTo(before.y - 60)

    // A fresh canvas: a palm lands first and starts a stroke, then the pen lands: only the pen draws.
    const b = setup()
    b.c.down(P(5, 200, 400))
    b.c.move(P(5, 210, 410))
    b.c.down(P(6, 50, 50, "pen"))
    b.c.move(P(6, 90, 50, "pen"))
    b.c.up(P(6, 90, 50, "pen"))
    b.c.up(P(5, 210, 410))
    const drawn = strokes(b.doc)
    expect(drawn).toHaveLength(1)
    expect(drawn[0]!.stroke.pressure).toBe(true)
  })

  it("the part eraser adds cuts and the whole eraser removes strokes", () => {
    const { c, doc, pen } = setup({ pen: { tool: "eraser", eraserMode: "partial" } })
    const a = c.toUnits({ x: 40, y: 100 })
    const line: StrokeV1 = { ...penStroke(0, 0), points: Array.from({ length: 21 }, (_, i) => ({ x: a.x + i * 100, y: a.y, p: 0.5 })) }
    addStroke(doc, line)
    const mid = c.toScreen({ x: a.x + 1000, y: a.y })
    drag(c, [
      [mid.x, mid.y - 30],
      [mid.x, mid.y + 30],
    ])
    expect(strokes(doc)).toHaveLength(1)
    expect(strokes(doc)[0]!.cuts.length).toBeGreaterThan(0)
    expect(pen.eraserMode).toBe("partial")
    const w = setup({ pen: { tool: "eraser", eraserMode: "stroke" }, doc })
    const left = c.toScreen({ x: a.x + 300, y: a.y })
    drag(w.c, [
      [left.x, left.y - 30],
      [left.x, left.y + 30],
    ])
    expect(strokes(doc)).toHaveLength(0)
  })

  it("holding still at the end of a stroke snaps it to a shape", () => {
    const { c, doc } = setup({ pen: { shapeSnap: true } })
    c.down(P(1, 50, 100))
    for (let i = 1; i <= 20; i++) c.move(P(1, 50 + i * 10, 100 + (i % 2)))
    vi.advanceTimersByTime(SNAP_MS + 10)
    expect(c.frame().live[0]!.stroke.tool).toBe("line")
    c.up(P(1, 250, 100))
    expect(strokes(doc)[0]!.stroke.tool).toBe("line")
  })

  it("the ruler draws a straight line", () => {
    const { c, doc } = setup({ pen: { tool: "ruler" } })
    drag(c, [
      [40, 40],
      [70, 90],
      [200, 120],
    ])
    const s = strokes(doc)[0]!.stroke
    expect(s.tool).toBe("line")
  })
})

describe("CanvasController: items and selection", () => {
  it("a tap places a sticky note, switches to Select and opens it for typing", () => {
    const s = setup({ pen: { tool: "sticky", stickyColour: "note-mint" } })
    drag(s.c, [[150, 200]])
    const items = pageRenderModel(s.doc).items
    expect(items).toHaveLength(1)
    expect(items[0]).toMatchObject({ t: "sticky", colour: "note-mint", layer: "under" })
    expect(s.pen.tool).toBe("lasso")
    expect(s.edits).toEqual([items[0]!.key])
    expect(s.c.sel.items).toEqual([items[0]!.key])
  })

  it("a lasso around ink selects it; dragging inside moves it in one undo step; delete removes it", () => {
    const { c, doc } = setup({ pen: { tool: "lasso" } })
    const um = createPageUndoManager(doc)
    const at = c.toUnits({ x: 100, y: 100 })
    addStroke(doc, penStroke(at.x, at.y))
    um.clear()
    drag(c, [
      [80, 80],
      [160, 80],
      [160, 130],
      [80, 130],
      [80, 80],
    ])
    expect(c.sel.strokes).toHaveLength(1)
    const before = strokes(doc)[0]!.patch
    expect(before).toBeNull()
    drag(c, [
      [105, 101],
      [125, 111],
      [145, 121],
    ])
    const moved = strokes(doc)[0]!.patch!
    expect(moved.affine[4]).toBeCloseTo((40 / c.view.zoom) * UNITS_PER_PT, -1)
    um.undo()
    expect(strokes(doc)[0]!.patch).toBeNull()
    c.action("delete")
    expect(strokes(doc)).toHaveLength(0)
  })

  it("copy, then paste on the same page, offsets the copy", () => {
    const { c, doc } = setup({ pen: { tool: "lasso" } })
    const at = c.toUnits({ x: 100, y: 100 })
    addStroke(doc, penStroke(at.x, at.y))
    drag(c, [[102, 100]])
    expect(c.sel.strokes).toHaveLength(1)
    c.action("copy")
    expect(getClipboard()?.data.strokes).toHaveLength(1)
    c.action("paste")
    const list = strokes(doc)
    expect(list).toHaveLength(2)
    expect(list[1]!.patch!.affine[4]).toBe(20 * UNITS_PER_PT)
  })

  it("dragging a corner handle resizes a sticky note", () => {
    const { c, doc } = setup({ pen: { tool: "lasso" } })
    const key = addItem(doc, newSticky(c.toUnits({ x: 150, y: 150 }), topItemZ(doc)))
    drag(c, [[150, 150]])
    expect(c.sel.items).toEqual([key])
    const box = c.selBox()!
    const corner = c.toScreen({ x: box.maxX, y: box.maxY })
    drag(c, [
      [corner.x + 4, corner.y + 4],
      [corner.x + 40, corner.y + 10],
    ])
    const it = pageRenderModel(doc).items[0]!
    expect(it.w).toBeGreaterThan(box.maxX - box.minX)
    expect(it.h).toBeGreaterThan(box.maxY - box.minY)
    expect(it.w - (box.maxX - box.minX)).toBeGreaterThan(it.h - (box.maxY - box.minY))
  })

  it("two quick taps on a sticky note open it for typing", () => {
    const s = setup({ pen: { tool: "lasso" } })
    const key = addItem(s.doc, newSticky(s.c.toUnits({ x: 150, y: 150 }), topItemZ(s.doc)))
    drag(s.c, [[150, 150]])
    expect(s.edits).toEqual([])
    drag(s.c, [[151, 151]])
    expect(s.edits).toEqual([key])
  })

  it("recolours ink with a patch and sticky notes with a note token", () => {
    const { c, doc } = setup({ pen: { tool: "lasso" } })
    const at = c.toUnits({ x: 100, y: 100 })
    addStroke(doc, penStroke(at.x, at.y))
    const key = addItem(doc, newSticky(c.toUnits({ x: 250, y: 300 }), topItemZ(doc)))
    c.setSelection({ strokes: [strokes(doc)[0]!.key], items: [key] })
    c.recolour("ink-red", "note-lilac")
    expect(strokes(doc)[0]!.patch!.colour).toBeGreaterThan(0)
    expect(pageRenderModel(doc).items[0]!.colour).toBe("note-lilac")
  })

  it("leaving Select drops the selection", () => {
    const s = setup({ pen: { tool: "lasso" } })
    const key = addItem(s.doc, newSticky(s.c.toUnits({ x: 150, y: 150 }), topItemZ(s.doc)))
    s.c.setSelection({ strokes: [], items: [key] })
    s.pen = { ...s.pen, tool: "pen" }
    s.c.toolChanged()
    expect(s.c.sel.items).toEqual([])
  })
})

describe("parsePenState", () => {
  it("keeps valid stored values and replaces the rest with defaults", () => {
    expect(parsePenState({ tool: "highlighter", penThickness: 3, sensitivity: "loud", sticker: "nope" })).toEqual({ ...DEFAULT_PEN, tool: "highlighter", penThickness: 3 })
    expect(parsePenState(null)).toEqual(DEFAULT_PEN)
  })
})
