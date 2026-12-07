import { inkColourIndex, UNITS_PER_PT, type Affine, type InkColourToken, type StrokeV1 } from "@personal/core"
import type * as Y from "yjs"
import { getClipboard, setClipboard } from "../clipboard"
import { INK_DESIGN_TOKEN } from "./colours"
import { newSticker, newSticky, newTextBox } from "../items"
import type { Stored } from "../../data/db"
import {
  addItem,
  addStroke,
  copySelection,
  cutStroke,
  deleteSelection,
  EMPTY_SELECTION,
  eraseStrokes,
  isEmptySelection,
  PAGE_LOCAL,
  pasteClip,
  patchStrokesEach,
  recolourSelection,
  topItemZ,
  transformSelection,
  updateItem,
  type PageRenderModel,
  type RenderItem,
  type RenderStroke,
  type Selection,
} from "../page-doc"
import type { PenState } from "../pen-state"
import { rewrapParagraph, straightenLines } from "../tidy"
import type { CachedStroke } from "./cache"
import { geometryFor, type PageGeometry } from "./geometry"
import { strokeOutline, strokeOutlines, subtractCuts, transformShape, type Bounds, type Ring, type Shape } from "./outline"
import { DEFAULT_SPACING_PT, isEndless, pageSizeOf } from "./paper"
import { hitItem, hitStroke, isScribble, lassoHits, liveSelection, scribbleTargets, selectionBounds } from "./select"
import { lineStroke, recogniseShape, shapeStroke } from "./shapes"
import { cutsForStroke, eraserHits, eraserRadiusUnits, PalmRejection, StrokeCapture } from "./tools"

/**
 * The notebook canvas's pointer logic (R1-2, R1-5..R1-8), with no platform code: what a pen,
 * finger or mouse does on a page or whiteboard for each tool, the view (pan and zoom), the
 * selection, and the selection's actions. Every change goes into the page's Yjs doc through
 * page-doc.ts. A platform feeds it pointers in screen points (relative to the canvas) and draws
 * what `frame()` returns. The phone canvas uses it; the web canvas (apps/app page-canvas.tsx) has
 * the same rules in its own event handlers.
 */

type XY = { x: number; y: number }
export type View = { x: number; y: number; zoom: number }
export type PointerKind = "pen" | "touch" | "mouse"
/** One pointer sample: position in screen points relative to the canvas, pressure 0..1, time in ms. */
export type CanvasPointer = { id: number; x: number; y: number; type: PointerKind; pressure: number; time: number }
export type Corner = { left: boolean; top: boolean }
export type SelectionAction = "delete" | "copy" | "duplicate" | "paste" | "straighten" | "cut"
export type PageLike = Pick<Stored<"note_pages">, "paper" | "paper_spacing_pt" | "paper_colour" | "width_pt" | "height_pt">
export type ItemBox = { x: number; y: number; w: number; h: number }
/** Eraser and lasso previews: a stroke drawn with a different shape, or hidden (null). */
export type Overrides = Map<string, Shape | null>

export type ControllerHost = {
  doc: () => Y.Doc
  page: () => PageLike & { id: string }
  pen: () => PenState
  setPen: (change: Partial<PenState>) => void
  onError: (message: string) => void
  /** Open a sticky note or text box for typing. */
  startEdit: (key: string) => void
  /** Something to draw changed; `base` when the page content (not only the live layer) must be redrawn. */
  changed: (what: { base: boolean }) => void
  /** The view moved (to remember where a whiteboard was looked at). */
  viewChanged?: (view: View) => void
}

export type LiveStroke = { stroke: StrokeV1; rings: Ring[] }

/** Everything a platform draws for one frame. Units are 1/20 pt unless noted. */
export type CanvasFrame = {
  model: PageRenderModel
  shapes: CachedStroke[]
  /** Changes whenever the page content must be drawn again (model, eraser or drag preview). */
  baseKey: string
  overrides: Overrides | null
  itemBoxes: Map<string, ItemBox> | null
  /** The stroke being drawn, a snapped shape or a ruler line. */
  live: LiveStroke[]
  lasso: XY[] | null
  eraser: { at: XY; radius: number } | null
  selection: Selection
  /** The selection's box (moved while dragging), or null. */
  selectionBox: Bounds | null
  /** While rewrapping: the new width. */
  rewrapWidth: number | null
  view: View
}

type Drag =
  | { kind: "move"; start: XY; affine: Affine }
  | { kind: "resize"; anchor: XY; start: XY; free: boolean; affine: Affine }
  | { kind: "rewrap"; left: number; width: number }
  | { kind: "pan"; from: XY; view: View }

/** Hold the pen this long without moving to snap the stroke to a shape. */
export const SNAP_MS = 550
/** Lasso taps and selection padding, in points. */
const TAP_PT = 6
const PAD_PT = 8
/** How close (screen points) a press must be to a selection handle to grab it. */
export const HANDLE_HIT = 22
/** Two taps on a note within this time open it for typing. */
const DOUBLE_TAP_MS = 400
/** Space around a notebook page on screen, in screen points. */
export const PAGE_MARGIN = 12
export const MIN_ZOOM = 0.1
export const MAX_ZOOM = 8
/** A notebook page zooms from fitting the width up to this many times larger. */
const PAGE_MAX_ZOOM = 6

const translate = (dx: number, dy: number): Affine => [1, 0, 0, 1, dx, dy]

export function mapBox(it: ItemBox, m: Affine): ItemBox {
  const x1 = m[0] * it.x + m[4]
  const x2 = m[0] * (it.x + it.w) + m[4]
  const y1 = m[3] * it.y + m[5]
  const y2 = m[3] * (it.y + it.h) + m[5]
  return { x: Math.min(x1, x2), y: Math.min(y1, y2), w: Math.abs(x2 - x1), h: Math.abs(y2 - y1) }
}

/** The eraser's preview of one stroke: the outline minus its cuts and the drag so far. */
export function erasedShape(rs: RenderStroke, path: XY[], radius: number): Shape {
  const outline = strokeOutlines(rs.stroke, rs.patch?.widthScale ?? 1)
  const extra = cutsForStroke(rs, path, radius)
  const local = subtractCuts(outline, [...rs.cuts.map((c) => c.cut), ...extra]) ?? outline.map((r) => [r])
  return transformShape(local, rs.patch?.affine)
}

export class CanvasController {
  readonly geometry: PageGeometry
  readonly palm = new PalmRejection()
  view: View = { x: 0, y: 0, zoom: 1 }
  size = { w: 0, h: 0 }
  sel: Selection = EMPTY_SELECTION
  /** The item open for typing (its text is not drawn on the page). */
  editing: string | null = null

  private model: PageRenderModel | null = null
  private shapes: CachedStroke[] = []
  private capture: StrokeCapture | null = null
  private snapped: StrokeV1 | null = null
  private snapTimer: ReturnType<typeof setTimeout> | null = null
  private snapAnchor: XY | null = null
  private erasing: { path: XY[]; touched: Set<string>; radius: number } | null = null
  private ruler: { from: XY; to: XY } | null = null
  private lasso: XY[] | null = null
  private drag: Drag | null = null
  private dragPointer = -1
  private touches = new Map<number, XY>()
  private pinch: { dist: number; mid: XY; view: View } | null = null
  private viewReady = false
  private lastTap: { key: string; time: number } | null = null
  private eraseSeq = 0
  private dragSeq = 0

  constructor(private readonly host: ControllerHost) {
    this.geometry = geometryFor(host.doc())
  }

  // --- View ---------------------------------------------------------------------------------

  private endless(): boolean {
    return isEndless(this.host.page())
  }

  private zoomRange(): { min: number; max: number } {
    if (this.endless()) return { min: MIN_ZOOM, max: MAX_ZOOM }
    const fit = this.fitZoom()
    return { min: fit, max: fit * PAGE_MAX_ZOOM }
  }

  private fitZoom(): number {
    const { width_pt } = pageSizeOf(this.host.page())
    return Math.max(0.01, (this.size.w - 2 * PAGE_MARGIN) / width_pt)
  }

  /** Keep the view in range: a page stays on screen (centred when smaller than the canvas). */
  clampView(v: View): View {
    const { min, max } = this.zoomRange()
    const zoom = Math.max(min, Math.min(max, v.zoom))
    if (this.endless()) return { x: v.x, y: v.y, zoom }
    const { width_pt, height_pt } = pageSizeOf(this.host.page())
    const m = PAGE_MARGIN / zoom
    const axis = (pos: number, page: number, screen: number, centre: boolean) => {
      const visible = screen / zoom
      if (page + 2 * m <= visible) return centre ? -(visible - page) / 2 : -m
      return Math.max(-m, Math.min(page + m - visible, pos))
    }
    return { zoom, x: axis(v.x, width_pt, this.size.w, true), y: axis(v.y, height_pt, this.size.h, false) }
  }

  setView(v: View): void {
    this.view = this.clampView(v)
    this.host.viewChanged?.(this.view)
    this.host.changed({ base: false })
  }

  /** The canvas was laid out (or resized). `initial` is a remembered whiteboard view. */
  setSize(w: number, h: number, initial?: View | null): void {
    const first = !this.viewReady && w > 0 && h > 0
    this.size = { w, h }
    if (first) {
      this.viewReady = true
      if (this.endless()) {
        // A new board opens with its origin (where templates are laid out) in the middle.
        this.view = initial && [initial.x, initial.y, initial.zoom].every(Number.isFinite) ? this.clampView(initial) : { x: -w / 2, y: -h / 2, zoom: 1 }
      } else this.view = this.clampView({ x: 0, y: 0, zoom: this.fitZoom() })
    } else this.view = this.clampView(this.view)
    this.host.changed({ base: false })
  }

  /** Page size or paper changed: fit a notebook page to the width again. */
  refit(): void {
    if (!this.endless() && this.viewReady) this.view = this.clampView({ x: 0, y: 0, zoom: this.fitZoom() })
    this.geometry.dirty = true
    this.host.changed({ base: true })
  }

  toUnits(p: XY): XY {
    return { x: Math.round((this.view.x + p.x / this.view.zoom) * UNITS_PER_PT), y: Math.round((this.view.y + p.y / this.view.zoom) * UNITS_PER_PT) }
  }

  toScreen(u: XY): XY {
    return { x: (u.x / UNITS_PER_PT - this.view.x) * this.view.zoom, y: (u.y / UNITS_PER_PT - this.view.y) * this.view.zoom }
  }

  /** Zoom by `k` keeping the point under (cx, cy) screen points where it is. */
  zoomAt(k: number, cx: number, cy: number): void {
    const { min, max } = this.zoomRange()
    const z = Math.max(min, Math.min(max, this.view.zoom * k))
    const wx = this.view.x + cx / this.view.zoom
    const wy = this.view.y + cy / this.view.zoom
    this.setView({ zoom: z, x: wx - cx / z, y: wy - cy / z })
  }

  zoomBy(k: number): void {
    this.zoomAt(k, this.size.w / 2, this.size.h / 2)
  }

  /** 100% (a whiteboard) or fit the width (a page), keeping the middle where it is. */
  zoomReset(): void {
    if (!this.endless()) return this.setView({ x: 0, y: 0, zoom: this.fitZoom() })
    const c = this.centrePt()
    this.setView({ zoom: 1, x: c.x - this.size.w / 2, y: c.y - this.size.h / 2 })
  }

  /** Show everything on a whiteboard. */
  fit(): void {
    this.ensureModel()
    const model = this.model!
    const b = selectionBounds({ strokes: this.shapes.map((x) => x.key), items: model.items.map((i) => i.key) }, this.shapes, model.items)
    if (!b) return this.setView({ zoom: 1, x: -this.size.w / 2, y: -this.size.h / 2 })
    const w = (b.maxX - b.minX) / UNITS_PER_PT + 80
    const h = (b.maxY - b.minY) / UNITS_PER_PT + 80
    const { min, max } = this.zoomRange()
    const z = Math.max(min, Math.min(max, Math.min(this.size.w / w, this.size.h / h, 2)))
    const cx = (b.minX + b.maxX) / 2 / UNITS_PER_PT
    const cy = (b.minY + b.maxY) / 2 / UNITS_PER_PT
    this.setView({ zoom: z, x: cx - this.size.w / 2 / z, y: cy - this.size.h / 2 / z })
  }

  private centrePt(): XY {
    return { x: this.view.x + this.size.w / 2 / this.view.zoom, y: this.view.y + this.size.h / 2 / this.view.zoom }
  }

  /** The middle of what is on screen, in units (templates are laid out there). */
  centre(): XY {
    const c = this.centrePt()
    return { x: Math.round(c.x * UNITS_PER_PT), y: Math.round(c.y * UNITS_PER_PT) }
  }

  // --- Model ---------------------------------------------------------------------------------

  private ensureModel(): void {
    const model = this.geometry.modelOf(this.host.doc())
    if (model !== this.model) {
      this.model = model
      this.shapes = this.geometry.shapes(model)
      const live = liveSelection(this.sel, model.strokes, model.items)
      if (live !== this.sel) this.sel = live
    }
  }

  /** The page content changed (the doc's update event): redraw. */
  docChanged(): void {
    this.host.changed({ base: true })
  }

  setSelection(sel: Selection): void {
    this.sel = sel
    this.host.changed({ base: false })
  }

  setEditing(key: string | null): void {
    this.editing = key
    this.host.changed({ base: true })
  }

  /** The tool changed: leaving Select drops the selection; anything in progress stops. */
  toolChanged(): void {
    if (this.host.pen().tool !== "lasso") this.sel = EMPTY_SELECTION
    this.cancelGesture()
    this.host.changed({ base: true })
  }

  // --- Frame ---------------------------------------------------------------------------------

  frame(): CanvasFrame {
    this.ensureModel()
    const model = this.model!
    const pen = this.host.pen()
    let overrides: Overrides | null = null
    let itemBoxes: Map<string, ItemBox> | null = null
    let baseKey = `${this.geometry.version}|${this.editing ?? ""}`
    const er = this.erasing
    if (er && er.touched.size) {
      overrides = new Map()
      const byKey = new Map(model.strokes.map((rs) => [rs.key, rs]))
      for (const key of er.touched) {
        const rs = byKey.get(key)
        if (rs) overrides.set(key, pen.eraserMode === "stroke" ? null : erasedShape(rs, er.path, er.radius))
      }
      baseKey += `|e${this.eraseSeq}`
    }
    const d = this.drag
    if (d && (d.kind === "move" || d.kind === "resize")) {
      overrides = new Map()
      itemBoxes = new Map()
      const keys = new Set(this.sel.strokes)
      for (const sh of this.shapes) if (keys.has(sh.key)) overrides.set(sh.key, transformShape(sh.shape, d.affine))
      const ik = new Set(this.sel.items)
      for (const it of model.items) if (ik.has(it.key)) itemBoxes.set(it.key, mapBox(it, d.affine))
      baseKey += `|d${this.dragSeq}`
    }
    const live: LiveStroke[] = []
    if (this.snapped) live.push({ stroke: this.snapped, rings: strokeOutlines(this.snapped) })
    else if (this.capture && this.capture.points.length) {
      const preview = this.capture.preview()
      live.push({ stroke: preview, rings: [strokeOutline(preview, 1, false)] })
    }
    if (this.ruler) {
      const line = lineStroke(this.ruler.from, this.ruler.to, this.baseStroke())
      live.push({ stroke: line, rings: strokeOutlines(line) })
    }
    const at = er?.path[er.path.length - 1]
    return {
      model,
      shapes: this.shapes,
      baseKey,
      overrides,
      itemBoxes,
      live,
      lasso: this.lasso && pen.tool === "lasso" ? this.lasso : null,
      eraser: at && er ? { at, radius: er.radius } : null,
      selection: this.sel,
      selectionBox: this.selBox(),
      rewrapWidth: d?.kind === "rewrap" ? d.width : null,
      view: this.view,
    }
  }

  /** The selection's box in units, moved while it is dragged. */
  selBox(): Bounds | null {
    this.ensureModel()
    if (isEmptySelection(this.sel)) return null
    const b = selectionBounds(this.sel, this.shapes, this.model!.items)
    if (!b) return null
    const d = this.drag
    if (d && (d.kind === "move" || d.kind === "resize")) {
      const m = mapBox({ x: b.minX, y: b.minY, w: b.maxX - b.minX, h: b.maxY - b.minY }, d.affine)
      return { minX: m.x, minY: m.y, maxX: m.x + m.w, maxY: m.y + m.h }
    }
    return b
  }

  /** Items in drawing order (the screen-reader list, the text editor). */
  items(): RenderItem[] {
    this.ensureModel()
    return this.model!.items
  }

  // --- Pointers ------------------------------------------------------------------------------

  /** Is anything being drawn, moved or zoomed right now? */
  get busy(): boolean {
    return Boolean(this.capture || this.erasing || this.ruler || this.lasso || this.drag || this.pinch)
  }

  down(p: CanvasPointer): void {
    if (p.type === "touch") this.touches.set(p.id, { x: p.x, y: p.y })
    // Two fingers: pinch to zoom and pan, never draw.
    if (this.touches.size >= 2) {
      this.cancelGesture()
      const [a, b] = [...this.touches.values()] as [XY, XY]
      this.pinch = { dist: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)), mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, view: { ...this.view } }
      this.host.changed({ base: true })
      return
    }
    if (this.pinch) return
    // After a pen is used, a finger pans (palm rejection still stops it drawing).
    if (p.type === "touch" && this.palm.fingersScroll) {
      this.drag = { kind: "pan", from: { x: p.x, y: p.y }, view: { ...this.view } }
      this.dragPointer = p.id
      return
    }
    const verdict = this.palm.down(p.id, p.type)
    if (verdict === "ignore") return
    if (verdict === "replace") {
      this.cancelGesture()
      this.palm.down(p.id, p.type)
    }
    this.start(p)
  }

  move(p: CanvasPointer): void {
    if (p.type === "touch" && this.touches.has(p.id)) this.touches.set(p.id, { x: p.x, y: p.y })
    if (this.pinch && this.touches.size >= 2) {
      const [a, b] = [...this.touches.values()] as [XY, XY]
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
      const v = this.pinch.view
      const { min, max } = this.zoomRange()
      const z = Math.max(min, Math.min(max, (v.zoom * Math.hypot(a.x - b.x, a.y - b.y)) / this.pinch.dist))
      // The point that was under the fingers' midpoint stays under it.
      const wx = v.x + this.pinch.mid.x / v.zoom
      const wy = v.y + this.pinch.mid.y / v.zoom
      this.setView({ zoom: z, x: wx - mid.x / z, y: wy - mid.y / z })
      return
    }
    if (this.drag?.kind === "pan" && this.dragPointer === p.id) {
      this.panTo(p)
      return
    }
    if (!this.palm.owns(p.id)) return
    this.moveOwned(p)
  }

  up(p: CanvasPointer, cancelled = false): void {
    this.touches.delete(p.id)
    if (this.pinch) {
      if (this.touches.size < 2) this.pinch = null
      this.palm.up(p.id)
      return
    }
    if (this.drag?.kind === "pan" && this.dragPointer === p.id) {
      this.drag = null
      this.dragPointer = -1
      return
    }
    if (!this.palm.owns(p.id)) return
    this.palm.up(p.id)
    this.end(p, cancelled)
  }

  private panTo(p: XY): void {
    const d = this.drag
    if (d?.kind !== "pan") return
    this.setView({ ...d.view, x: d.view.x - (p.x - d.from.x) / d.view.zoom, y: d.view.y - (p.y - d.from.y) / d.view.zoom })
  }

  /** A press with the Select tool on one of the selection's handles (screen points). */
  private handleAt(p: XY): { kind: "resize"; corner: Corner } | { kind: "rewrap" } | null {
    const b = this.selBox()
    if (!b) return null
    const a = this.toScreen({ x: b.minX, y: b.minY })
    const c = this.toScreen({ x: b.maxX, y: b.maxY })
    const near = (x: number, y: number) => Math.hypot(p.x - x, p.y - y) <= HANDLE_HIT
    for (const corner of [
      { left: true, top: true },
      { left: false, top: true },
      { left: true, top: false },
      { left: false, top: false },
    ]) {
      if (near(corner.left ? a.x - 4 : c.x + 4, corner.top ? a.y - 4 : c.y + 4)) return { kind: "resize", corner }
    }
    if (this.sel.strokes.length >= 2 && near(c.x + 4, (a.y + c.y) / 2)) return { kind: "rewrap" }
    return null
  }

  private start(p: CanvasPointer): void {
    const pen = this.host.pen()
    const at = this.toUnits(p)
    this.ensureModel()
    if (pen.tool === "hand") {
      this.drag = { kind: "pan", from: { x: p.x, y: p.y }, view: { ...this.view } }
      this.dragPointer = p.id
      this.palm.up(p.id)
      return
    }
    if (pen.tool === "eraser") {
      this.erasing = { path: [at], touched: new Set(), radius: eraserRadiusUnits(pen.eraserThickness) }
      this.eraseAt()
    } else if (pen.tool === "ruler") {
      this.ruler = { from: at, to: at }
    } else if (pen.tool === "lasso") {
      const b = this.selBox()
      const pad = PAD_PT * UNITS_PER_PT
      // Inside the box always moves it (a small selection's handles overlap it); near a corner resizes.
      const within = (m: number) => Boolean(b && at.x >= b.minX - m && at.x <= b.maxX + m && at.y >= b.minY - m && at.y <= b.maxY + m)
      const small = b ? Math.min(b.maxX - b.minX, b.maxY - b.minY) * (this.view.zoom / UNITS_PER_PT) < 2 * HANDLE_HIT : false
      const handle = within(0) || (small && within(pad)) ? null : this.handleAt(p)
      if (handle && b) {
        if (handle.kind === "rewrap") this.drag = { kind: "rewrap", left: b.minX, width: b.maxX - b.minX }
        else {
          const { corner } = handle
          const anchor = { x: corner.left ? b.maxX : b.minX, y: corner.top ? b.maxY : b.minY }
          const start = { x: corner.left ? b.minX : b.maxX, y: corner.top ? b.minY : b.maxY }
          const byKey = new Map(this.model!.items.map((i) => [i.key, i]))
          const single = this.sel.strokes.length === 0 && this.sel.items.length === 1 ? byKey.get(this.sel.items[0]!) : undefined
          this.drag = { kind: "resize", anchor, start, free: Boolean(single && single.t !== "sticker"), affine: translate(0, 0) }
        }
      } else if (b && at.x >= b.minX - pad && at.x <= b.maxX + pad && at.y >= b.minY - pad && at.y <= b.maxY + pad) {
        this.drag = { kind: "move", start: at, affine: translate(0, 0) }
        this.lasso = [at]
      } else {
        const it = hitItem(this.model!.items, at)
        if (it) {
          this.sel = { strokes: [], items: [it.key] }
          this.drag = { kind: "move", start: at, affine: translate(0, 0) }
          this.lasso = [at]
        } else this.lasso = [at]
      }
    } else if (pen.tool === "sticky" || pen.tool === "text" || pen.tool === "sticker") {
      // Placed on release, so a tap places it and nothing happens on a cancelled touch.
      this.lasso = [at]
    } else {
      this.capture = new StrokeCapture({
        tool: pen.tool,
        colour: pen.tool === "highlighter" ? pen.highlighterColour : pen.penColour,
        thickness: pen.tool === "highlighter" ? pen.highlighterThickness : pen.penThickness,
        pressure: p.type === "pen",
        sensitivity: pen.sensitivity,
        startedAt: Date.now(),
      })
      this.snapped = null
      this.snapAnchor = at
      this.capture.add(at.x, at.y, p.pressure, p.time)
      this.armSnap()
    }
    this.host.changed({ base: false })
  }

  private moveOwned(p: CanvasPointer): void {
    const d = this.drag
    if (d?.kind === "pan") return this.panTo(p)
    const at = this.toUnits(p)
    if (d?.kind === "move") {
      d.affine = translate(at.x - d.start.x, at.y - d.start.y)
      this.lasso?.push(at)
      this.dragSeq++
      return this.host.changed({ base: true })
    }
    if (d?.kind === "resize") {
      const sx = (at.x - d.anchor.x) / (d.start.x - d.anchor.x || 1)
      const sy = (at.y - d.anchor.y) / (d.start.y - d.anchor.y || 1)
      const kx = Math.max(0.05, d.free ? sx : Math.max(sx, sy))
      const ky = Math.max(0.05, d.free ? sy : Math.max(sx, sy))
      d.affine = [kx, 0, 0, ky, d.anchor.x * (1 - kx), d.anchor.y * (1 - ky)]
      this.dragSeq++
      return this.host.changed({ base: true })
    }
    if (d?.kind === "rewrap") {
      d.width = Math.max(20 * UNITS_PER_PT, at.x - d.left)
      return this.host.changed({ base: false })
    }
    if (this.ruler) this.ruler.to = at
    else if (this.lasso) this.lasso.push(at)
    else if (this.capture) {
      if (!this.snapped) this.capture.add(at.x, at.y, p.pressure, p.time)
      const a = this.snapAnchor
      if (a && Math.hypot(at.x - a.x, at.y - a.y) > 2 * UNITS_PER_PT) {
        this.snapAnchor = at
        if (!this.snapped) this.armSnap()
      }
    } else if (this.erasing) {
      this.erasing.path.push(at)
      this.eraseAt()
      return this.host.changed({ base: this.erasing.touched.size > 0 })
    }
    this.host.changed({ base: false })
  }

  private eraseAt(): void {
    const er = this.erasing
    if (!er) return
    const seg = er.path.slice(-Math.min(er.path.length, 6))
    for (const k of eraserHits(this.shapes, seg, er.radius)) er.touched.add(k)
    this.eraseSeq++
  }

  private end(p: CanvasPointer, cancelled: boolean): void {
    const doc = this.host.doc()
    const pen = this.host.pen()
    const at = this.toUnits(p)
    this.clearSnap()
    const drag = this.drag
    this.drag = null
    if (drag?.kind === "move") {
      const path = this.lasso
      this.lasso = null
      if (!cancelled) {
        // A press that barely moved is a tap: it keeps the selection, and a second tap on a note opens it for typing.
        if (!path || pathLength(path) < TAP_PT * UNITS_PER_PT) this.secondTap(this.model ? hitItem(this.model.items, path?.[0] ?? at) : null)
        else transformSelection(doc, this.sel, drag.affine)
      }
      return this.host.changed({ base: true })
    }
    if (drag?.kind === "resize") {
      if (!cancelled && (drag.affine[0] !== 1 || drag.affine[3] !== 1)) transformSelection(doc, this.sel, drag.affine, { scaleText: !drag.free })
      return this.host.changed({ base: true })
    }
    if (drag?.kind === "rewrap") {
      if (!cancelled) {
        const keys = new Set(this.sel.strokes)
        const boxes = this.shapes.filter((x) => keys.has(x.key)).map((x) => ({ key: x.key, bounds: x.bounds }))
        patchStrokesEach(doc, rewrapParagraph(boxes, drag.width, this.paperSpacing()))
      }
      return this.host.changed({ base: true })
    }
    if (this.capture) {
      const cap = this.capture
      const snapped = this.snapped
      this.capture = null
      this.snapped = null
      if (!cancelled && !snapped) cap.add(at.x, at.y, p.pressure, p.time)
      const stroke = cancelled ? null : (snapped ?? cap.build())
      if (stroke) {
        // Scribble to erase: a quick back-and-forth over ink erases what it covers instead of drawing.
        if (!snapped && pen.tool === "pen" && pen.scribbleErase && isScribble(stroke.points)) {
          const targets = scribbleTargets(stroke.points, this.shapes, stroke.width / 2 + 2 * UNITS_PER_PT)
          if (targets.length) {
            eraseStrokes(doc, targets)
            return this.host.changed({ base: true })
          }
        }
        const r = addStroke(doc, stroke)
        if (!r.ok) this.host.onError(r.error === "page_full" ? "This page is full. Add a new page." : "Couldn't save that stroke.")
      }
    } else if (this.erasing) {
      const er = this.erasing
      this.erasing = null
      if (!cancelled && er.touched.size && this.model) {
        const byKey = new Map(this.model.strokes.map((rs) => [rs.key, rs]))
        if (pen.eraserMode === "stroke") eraseStrokes(doc, [...er.touched])
        else {
          doc.transact(() => {
            const gone: string[] = []
            for (const key of er.touched) {
              const rs = byKey.get(key)
              if (!rs) continue
              // Fully rubbed out: erase the stroke, so compaction can drop its bytes.
              if (erasedShape(rs, er.path, er.radius).length === 0) gone.push(key)
              else for (const cut of cutsForStroke(rs, er.path, er.radius)) cutStroke(doc, key, cut)
            }
            if (gone.length) eraseStrokes(doc, gone)
          }, PAGE_LOCAL)
        }
      }
    } else if (this.ruler) {
      const { from, to } = this.ruler
      this.ruler = null
      if (!cancelled && Math.hypot(to.x - from.x, to.y - from.y) >= 2 * UNITS_PER_PT) {
        const r = addStroke(doc, lineStroke(from, to, this.baseStroke()))
        if (!r.ok) this.host.onError("This page is full. Add a new page.")
      }
    } else if (this.lasso) {
      const path = this.lasso
      this.lasso = null
      if (!cancelled) {
        const tap = pathLength(path) < TAP_PT * UNITS_PER_PT
        if (pen.tool === "sticky" || pen.tool === "text" || pen.tool === "sticker") {
          if (tap) this.placeItem(at)
        } else if (tap) this.tapSelect(at)
        else if (this.model) this.sel = lassoHits(path, this.shapes, this.model.items)
      }
    }
    this.host.changed({ base: true })
  }

  /** A tap with Select: pick the item or stroke under it. */
  private tapSelect(at: XY): void {
    const it = this.model ? hitItem(this.model.items, at) : null
    const key = it ? null : hitStroke(this.shapes, at, TAP_PT * UNITS_PER_PT)
    this.sel = it ? { strokes: [], items: [it.key] } : key ? { strokes: [key], items: [] } : EMPTY_SELECTION
    this.secondTap(it)
  }

  /** Two quick taps on a sticky note or text box open it for typing (the web's double-click). */
  private secondTap(it: RenderItem | null): void {
    const now = Date.now()
    if (it && (it.t === "sticky" || it.t === "text") && this.lastTap?.key === it.key && now - this.lastTap.time <= DOUBLE_TAP_MS) {
      this.lastTap = null
      this.startEdit(it.key)
      return
    }
    this.lastTap = it ? { key: it.key, time: now } : null
  }

  cancelGesture(): void {
    this.clearSnap()
    this.capture = null
    this.snapped = null
    this.erasing = null
    this.ruler = null
    this.lasso = null
    if (this.drag?.kind !== "pan") this.drag = null
    this.palm.reset()
  }

  private clearSnap(): void {
    if (this.snapTimer) clearTimeout(this.snapTimer)
    this.snapTimer = null
  }

  private armSnap(): void {
    this.clearSnap()
    const pen = this.host.pen()
    if (!pen.shapeSnap || pen.tool !== "pen") return
    this.snapTimer = setTimeout(() => {
      this.snapTimer = null
      const cap = this.capture
      if (!cap || this.snapped) return
      const shape = recogniseShape(cap.points)
      if (shape) {
        this.snapped = shapeStroke(shape, cap.preview())
        this.host.changed({ base: false })
      }
    }, SNAP_MS)
  }

  private baseStroke(): StrokeV1 {
    const p = this.host.pen()
    const cap = new StrokeCapture({ tool: "pen", colour: p.penColour, thickness: p.penThickness, pressure: false, sensitivity: p.sensitivity, startedAt: Date.now() })
    cap.add(0, 0, 0.5, 0)
    return cap.preview()
  }

  // --- Items and actions ---------------------------------------------------------------------

  private startEdit(key: string): void {
    this.sel = { strokes: [], items: [key] }
    this.editing = key
    this.host.startEdit(key)
  }

  private placeItem(at: XY): void {
    const doc = this.host.doc()
    const pen = this.host.pen()
    const z = topItemZ(doc)
    let key: string
    if (pen.tool === "sticky") key = addItem(doc, newSticky(at, z, pen.stickyColour))
    else if (pen.tool === "text") key = addItem(doc, newTextBox(at, z, INK_DESIGN_TOKEN[pen.penColour] ?? "ink"))
    else key = addItem(doc, newSticker(at, z, pen.sticker))
    // Placed: switch to Select so it can be moved straight away; sticky notes and text open for typing.
    const tool = pen.tool
    this.host.setPen({ tool: "lasso" })
    if (tool === "sticker") this.sel = { strokes: [], items: [key] }
    else this.startEdit(key)
  }

  private paperSpacing(): { paperSpacing?: number } {
    const p = this.host.page()
    return p.paper === "lined" || p.paper === "cornell" ? { paperSpacing: (p.paper_spacing_pt ?? DEFAULT_SPACING_PT[p.paper]) * UNITS_PER_PT } : {}
  }

  action(a: SelectionAction): void {
    const doc = this.host.doc()
    const pageId = this.host.page().id
    this.ensureModel()
    if (a === "paste") {
      const c = getClipboard()
      if (!c) return
      const offset = c.pageId === pageId ? 20 * UNITS_PER_PT : 0
      const r = pasteClip(doc, c.data, offset, offset)
      if (r.ok) this.sel = r.value
      else this.host.onError(r.message)
      return this.host.changed({ base: true })
    }
    if (isEmptySelection(this.sel)) return
    if (a === "copy" || a === "cut") {
      setClipboard(copySelection(doc, this.sel), pageId)
      if (a === "cut") {
        deleteSelection(doc, this.sel)
        this.sel = EMPTY_SELECTION
      }
    } else if (a === "duplicate") {
      const r = pasteClip(doc, copySelection(doc, this.sel), 20 * UNITS_PER_PT, 20 * UNITS_PER_PT)
      if (r.ok) this.sel = r.value
      else this.host.onError(r.message)
    } else if (a === "delete") {
      deleteSelection(doc, this.sel)
      this.sel = EMPTY_SELECTION
    } else if (a === "straighten") {
      const keys = new Set(this.sel.strokes)
      const boxes = this.shapes.filter((x) => keys.has(x.key)).map((x) => ({ key: x.key, bounds: x.bounds }))
      patchStrokesEach(doc, straightenLines(boxes, this.paperSpacing()))
    }
    this.host.changed({ base: true })
  }

  /** Recolour the selection: an ink colour for strokes, text boxes and stickers; a note colour for sticky notes. */
  recolour(ink: InkColourToken | null, sticky: string | null): void {
    const doc = this.host.doc()
    this.ensureModel()
    const byKey = new Map(this.model!.items.map((i) => [i.key, i]))
    doc.transact(() => {
      if (ink !== null) {
        // Ink colours apply to strokes, text boxes and stickers; sticky notes keep their paper.
        const items = this.sel.items.filter((k) => byKey.get(k)?.t === "text" || byKey.get(k)?.t === "sticker")
        const idx = inkColourIndex(ink)
        if (idx >= 0 && this.sel.strokes.length) recolourSelection(doc, { strokes: this.sel.strokes, items: [] }, { ink: idx })
        for (const k of items) updateItem(doc, k, { colour: INK_DESIGN_TOKEN[ink] ?? "ink" })
      }
      if (sticky !== null) for (const k of this.sel.items) if (byKey.get(k)?.t === "sticky") updateItem(doc, k, { colour: sticky })
    }, PAGE_LOCAL)
    this.host.changed({ base: true })
  }

  dispose(): void {
    this.cancelGesture()
  }
}

function pathLength(path: readonly XY[]): number {
  let len = 0
  for (let i = 1; i < path.length; i++) len += Math.hypot(path[i]!.x - path[i - 1]!.x, path[i]!.y - path[i - 1]!.y)
  return len
}
