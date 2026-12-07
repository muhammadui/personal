import {
  addItem,
  addStroke,
  copySelection,
  cutStroke,
  cutsForStroke,
  deleteItem,
  deleteSelection,
  EMPTY_SELECTION,
  eraserHits,
  eraserRadiusUnits,
  eraseStrokes,
  hitItem,
  hitStroke,
  INK_DESIGN_TOKEN,
  isEmptySelection,
  isScribble,
  lassoHits,
  lineStroke,
  liveSelection,
  newSticker,
  newSticky,
  newTextBox,
  PalmRejection,
  PAGE_LOCAL,
  pageSizeOf,
  pasteClip,
  patchStrokesEach,
  recolourSelection,
  recogniseShape,
  rewrapParagraph,
  scribbleTargets,
  selectionBounds,
  shapeStroke,
  snapAngle,
  straightenLines,
  StrokeCapture,
  strokeLook,
  strokeOutline,
  strokeOutlines,
  subtractCuts,
  topItemZ,
  transformSelection,
  transformShape,
  updateItem,
  DEFAULT_SPACING_PT,
  type Bounds,
  type CachedStroke,
  type PageRenderModel,
  type RenderItem,
  type RenderStroke,
  type Selection,
  type Shape,
} from "@personal/client"
import { inkColourIndex, UNITS_PER_PT, type Affine, type InkColourToken, type StrokeV1 } from "@personal/core"
import { useEffect, useRef, useState, type CSSProperties } from "react"
import type * as Y from "yjs"
import { getClipboard, setClipboard } from "./clipboard"
import { inkFill, isDarkTheme, tokenReader } from "./ink-colours"
import { itemLabel, type ItemBox } from "./item-draw"
import { PageRenderer, rendererFor, shapePath, type DrawStats, type Overrides, type PageLike } from "./page-renderer"
import type { PenState } from "./pen-settings"
import { SelectionBar } from "./selection-bar"
import { TextEditor } from "./text-editor"
import { ZoomControls } from "./zoom-controls"

type XY = { x: number; y: number }
export type Corner = { left: boolean; top: boolean }
type View = { x: number; y: number; zoom: number }

/** The canvas's commands for the screen around it (templates go where you are looking). */
export type CanvasApi = { centre: () => XY }

type Props = {
  doc: Y.Doc
  page: PageLike & { id: string }
  pen: PenState
  onPenChange?: (change: Partial<PenState>) => void
  /** Accessible name, e.g. "Page 2 of 5". */
  label: string
  readOnly?: boolean
  /** A whiteboard: one endless page you pan and zoom. */
  endless?: boolean
  onError?: (message: string) => void
  /** After each draw (stroke count, timing). */
  onDrawn?: (stats: DrawStats) => void
  apiRef?: { current: CanvasApi | null }
}

const MIN_ZOOM = 0.1
const MAX_ZOOM = 8
/** Hold the pen this long without moving to snap the stroke to a shape. */
const SNAP_MS = 550
/** Lasso taps and selection padding, in points. */
const TAP_PT = 6
const PAD_PT = 8

const translate = (dx: number, dy: number): Affine => [1, 0, 0, 1, dx, dy]
const clampZoom = (z: number) => Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, z))

/** The eraser's preview of one stroke: the outline minus its cuts and the drag so far. */
function erasedShape(rs: RenderStroke, path: XY[], radius: number): Shape {
  const outline = strokeOutlines(rs.stroke, rs.patch?.widthScale ?? 1)
  const extra = cutsForStroke(rs, path, radius)
  const local = subtractCuts(outline, [...rs.cuts.map((c) => c.cut), ...extra]) ?? outline.map((r) => [r])
  return transformShape(local, rs.patch?.affine)
}

function mapBox(it: ItemBox, m: Affine): ItemBox {
  const x1 = m[0] * it.x + m[4]
  const x2 = m[0] * (it.x + it.w) + m[4]
  const y1 = m[3] * it.y + m[5]
  const y2 = m[3] * (it.y + it.h) + m[5]
  return { x: Math.min(x1, x2), y: Math.min(y1, y2), w: Math.abs(x2 - x1), h: Math.abs(y2 - y1) }
}

function viewKey(pageId: string) {
  return `personal.board-view.${pageId}`
}

type Drag =
  | { kind: "move"; start: XY; affine: Affine }
  | { kind: "resize"; anchor: XY; start: XY; free: boolean; affine: Affine }
  | { kind: "rewrap"; left: number; width: number }
  | { kind: "pan"; client: XY; view: View }

type Overlay = {
  sel: Selection
  /** Selection box in CSS pixels, relative to the canvas. */
  box: { x: number; y: number; w: number; h: number } | null
  rewrapWidth: number | null
  cssPerPt: number
  origin: XY
  items: RenderItem[]
  zoom: number
  canPaste: boolean
}

/**
 * One notebook page or whiteboard you can draw on (R1-2, R1-5..R1-8): paper, items and ink on a
 * base canvas, the stroke in progress (and the lasso, eraser and ruler) on a live canvas above
 * it, and the selection and text editing as HTML on top. Pointer Events with pressure and palm
 * rejection. A whiteboard pans and zooms (two fingers, trackpad, Space-drag or the hand). Every
 * change goes into the page's Yjs doc through @personal/client; the open doc saves it to the log
 * and outbox off the drawing path.
 */
export function PageCanvas({ doc, page, pen, onPenChange, label, readOnly = false, endless = false, onError, onDrawn, apiRef }: Props) {
  const wrap = useRef<HTMLDivElement>(null)
  const baseRef = useRef<HTMLCanvasElement>(null)
  const liveRef = useRef<HTMLCanvasElement>(null)
  const [fingersScroll, setFingersScroll] = useState(false)
  const [overlay, setOverlay] = useState<Overlay>({ sel: EMPTY_SELECTION, box: null, rewrapWidth: null, cssPerPt: 1, origin: { x: 0, y: 0 }, items: [], zoom: 1, canPaste: false })
  const [editing, setEditing] = useState<string | null>(null)
  const [panning, setPanning] = useState(false)
  const { width_pt, height_pt } = pageSizeOf(page)

  // Everything the event handlers need, kept in one ref so they never go stale.
  const st = useRef({
    renderer: new PageRenderer(),
    model: null as PageRenderModel | null,
    shapes: [] as CachedStroke[],
    frame: 0,
    cssW: 0,
    cssH: 0,
    dpr: 1,
    palm: new PalmRejection(),
    capture: null as StrokeCapture | null,
    snapped: null as StrokeV1 | null,
    snapTimer: 0 as ReturnType<typeof setTimeout> | 0,
    snapAnchor: null as XY | null,
    erasing: null as { path: XY[]; touched: Set<string>; radius: number } | null,
    ruler: null as { from: XY; to: XY } | null,
    lasso: null as XY[] | null,
    drag: null as Drag | null,
    dragPointer: -1,
    touches: new Map<number, XY>(),
    pinch: null as { dist: number; mid: XY; view: View } | null,
    view: { x: 0, y: 0, zoom: 1 } as View,
    viewReady: false,
    space: false,
    sel: EMPTY_SELECTION as Selection,
    editing: null as string | null,
    hover: null as XY | null,
    resize: null as (() => void) | null,
    request: () => {},
    api: null as null | {
      startHandle: (e: React.PointerEvent, kind: "resize" | "rewrap", corner: Corner) => void
      moveHandle: (e: React.PointerEvent) => void
      endHandle: () => void
      zoomBy: (k: number) => void
      zoomReset: () => void
      fit: () => void
      setSelection: (sel: Selection) => void
      action: (a: "delete" | "copy" | "duplicate" | "paste" | "straighten" | "cut") => void
      recolour: (ink: string | null, item: string | null) => void
    },
    mountedAt: 0,
    firstPaint: false,
    overlaySig: "",
    props: { doc, page, pen, readOnly, onError, onDrawn, endless, onPenChange },
  })
  st.current.props = { doc, page, pen, readOnly, onError, onDrawn, endless, onPenChange }
  st.current.editing = editing

  useEffect(() => {
    const s = st.current
    s.renderer = rendererFor(doc)
    s.renderer.invalidate()
    s.model = null
    s.sel = EMPTY_SELECTION
    // The doc is loaded when this runs: first paint is measured from here (plan section 11).
    s.mountedAt = performance.now()
    s.firstPaint = false

    const isEndless = () => s.props.endless
    const cssPerPt = () => (isEndless() ? s.view.zoom : s.cssW / pageSizeOf(s.props.page).width_pt)
    const origin = (): XY => (isEndless() ? { x: s.view.x, y: s.view.y } : { x: 0, y: 0 })
    const scale = () => cssPerPt() * s.dpr
    const unitsToCss = (u: XY): XY => {
      const o = origin()
      return { x: (u.x / UNITS_PER_PT - o.x) * cssPerPt(), y: (u.y / UNITS_PER_PT - o.y) * cssPerPt() }
    }

    // --- Drawing ---------------------------------------------------------------------------
    const liveTransform = (ctx: CanvasRenderingContext2D) => {
      const k = scale() / UNITS_PER_PT
      const o = origin()
      ctx.setTransform(k, 0, 0, k, -o.x * scale(), -o.y * scale())
      return k
    }

    const fillStroke = (ctx: CanvasRenderingContext2D, stroke: StrokeV1, rings: ReturnType<typeof strokeOutlines>, token: (n: string) => string) => {
      const look = strokeLook({ key: "", stroke, patch: null, cuts: [] })
      ctx.globalAlpha = look.opacity
      ctx.fillStyle = inkFill(look, token)
      ctx.fill(shapePath(rings.map((r) => [r])), "nonzero")
      ctx.globalAlpha = 1
    }

    const drawLive = () => {
      const canvas = liveRef.current
      const ctx = canvas?.getContext("2d")
      if (!canvas || !ctx) return
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      ctx.clearRect(0, 0, canvas.width, canvas.height)
      const token = tokenReader()
      const k = liveTransform(ctx)
      if (s.snapped) fillStroke(ctx, s.snapped, strokeOutlines(s.snapped), token)
      else if (s.capture && s.capture.points.length) {
        const preview = s.capture.preview()
        fillStroke(ctx, preview, [strokeOutline(preview, 1, false)], token)
      }
      if (s.ruler) {
        const line = lineStroke(s.ruler.from, s.ruler.to, baseStroke())
        fillStroke(ctx, line, strokeOutlines(line), token)
      }
      if (s.lasso && s.lasso.length > 1) {
        ctx.beginPath()
        ctx.moveTo(s.lasso[0]!.x, s.lasso[0]!.y)
        for (const p of s.lasso) ctx.lineTo(p.x, p.y)
        ctx.lineWidth = 1.5 / k
        ctx.setLineDash([6 / k, 4 / k])
        ctx.strokeStyle = token("brand-blue")
        ctx.stroke()
        ctx.setLineDash([])
      }
      const cursor = s.erasing ? s.erasing.path[s.erasing.path.length - 1] : s.props.pen.tool === "eraser" ? s.hover : null
      if (cursor && !s.props.readOnly) {
        const r = eraserRadiusUnits(s.props.pen.eraserThickness)
        ctx.beginPath()
        ctx.arc(cursor.x, cursor.y, r, 0, Math.PI * 2)
        ctx.lineWidth = 1.5 / k
        ctx.strokeStyle = token("line-control")
        ctx.stroke()
      }
    }

    /** The selection drawn at its dragged place (lasso move or resize in progress). */
    const dragPreview = (): { overrides?: Overrides; itemBoxes?: Map<string, ItemBox> } => {
      const d = s.drag
      if (!d || (d.kind !== "move" && d.kind !== "resize") || !s.model) return {}
      const overrides: Overrides = new Map()
      const keys = new Set(s.sel.strokes)
      for (const sh of s.shapes) if (keys.has(sh.key)) overrides.set(sh.key, transformShape(sh.shape, d.affine))
      const itemBoxes = new Map<string, ItemBox>()
      const ik = new Set(s.sel.items)
      for (const it of s.model.items) if (ik.has(it.key)) itemBoxes.set(it.key, mapBox(it, d.affine))
      return { overrides, itemBoxes }
    }

    const selBox = (): Bounds | null => {
      if (!s.model || isEmptySelection(s.sel)) return null
      const b = selectionBounds(s.sel, s.shapes, s.model.items)
      if (!b) return null
      const d = s.drag
      if (d && (d.kind === "move" || d.kind === "resize")) {
        const m = mapBox({ x: b.minX, y: b.minY, w: b.maxX - b.minX, h: b.maxY - b.minY }, d.affine)
        return { minX: m.x, minY: m.y, maxX: m.x + m.w, maxY: m.y + m.h }
      }
      return b
    }

    const updateOverlay = () => {
      const b = selBox()
      const k = cssPerPt()
      const o = origin()
      const box = b
        ? (() => {
            const a = unitsToCss({ x: b.minX, y: b.minY })
            const c = unitsToCss({ x: b.maxX, y: b.maxY })
            return { x: a.x, y: a.y, w: c.x - a.x, h: c.y - a.y }
          })()
        : null
      const rewrapWidth = s.drag?.kind === "rewrap" ? (s.drag.width / UNITS_PER_PT) * k : null
      const items = s.model?.items ?? []
      const canPaste = Boolean(getClipboard())
      const sig = `${s.sel.strokes.join()}|${s.sel.items.join()}|${box ? [box.x, box.y, box.w, box.h].map((v) => v.toFixed(1)).join() : ""}|${rewrapWidth}|${k}|${o.x},${o.y}|${items.map((i) => `${i.key}${i.x},${i.y},${i.w},${i.h}${i.text}${i.colour}`).join()}|${canPaste}`
      if (sig === s.overlaySig) return
      s.overlaySig = sig
      setOverlay({ sel: s.sel, box, rewrapWidth, cssPerPt: k, origin: o, items, zoom: s.view.zoom, canPaste })
    }

    const render = () => {
      s.frame = 0
      const canvas = baseRef.current
      const ctx = canvas?.getContext("2d")
      if (!canvas || !ctx || s.cssW === 0) return
      s.model = s.renderer.modelOf(s.props.doc)
      const live = liveSelection(s.sel, s.model.strokes, s.model.items)
      if (live !== s.sel) s.sel = live
      let overrides: Overrides | undefined
      if (s.erasing && s.erasing.touched.size) {
        overrides = new Map()
        const byKey = new Map(s.model.strokes.map((rs) => [rs.key, rs]))
        for (const key of s.erasing.touched) {
          const rs = byKey.get(key)
          if (!rs) continue
          overrides.set(key, s.props.pen.eraserMode === "stroke" ? null : erasedShape(rs, s.erasing.path, s.erasing.radius))
        }
      }
      const preview = dragPreview()
      const stats = s.renderer.draw(ctx, s.props.page, s.model, scale(), {
        ...(overrides ? { overrides } : preview.overrides ? { overrides: preview.overrides } : {}),
        ...(preview.itemBoxes ? { itemBoxes: preview.itemBoxes } : {}),
        origin: origin(),
        hideTextOf: s.editing,
      })
      s.shapes = s.renderer.lastShapes
      const el = wrap.current
      if (el) {
        el.setAttribute("data-strokes", String(stats.strokes))
        el.setAttribute("data-draw-ms", stats.ms.toFixed(1))
        el.setAttribute("data-cuts", String(stats.cuts))
        el.setAttribute("data-items", String(s.model.items.length))
        el.setAttribute("data-patched", String(s.model.strokes.filter((x) => x.patch).length))
        el.setAttribute("data-selected", String(s.sel.strokes.length + s.sel.items.length))
        if (isEndless()) {
          el.setAttribute("data-zoom", s.view.zoom.toFixed(2))
          el.setAttribute("data-view", `${Math.round(s.view.x)},${Math.round(s.view.y)}`)
        }
        if (!s.firstPaint) {
          s.firstPaint = true
          el.setAttribute("data-first-paint-ms", (performance.now() - s.mountedAt).toFixed(1))
        }
      }
      drawLive()
      updateOverlay()
      s.props.onDrawn?.(stats)
    }
    const request = () => {
      if (!s.frame) s.frame = requestAnimationFrame(render)
    }
    s.request = request

    const onUpdate = () => request()
    doc.on("update", onUpdate)

    const saveView = () => {
      try {
        localStorage.setItem(viewKey(s.props.page.id), JSON.stringify(s.view))
      } catch {
        // Storage can be unavailable; the view still works for this visit.
      }
    }
    let saveViewTimer: ReturnType<typeof setTimeout> | 0 = 0
    const setView = (v: View) => {
      s.view = { x: v.x, y: v.y, zoom: clampZoom(v.zoom) }
      s.renderer.invalidate()
      request()
      if (saveViewTimer) clearTimeout(saveViewTimer)
      saveViewTimer = setTimeout(saveView, 400)
    }
    /** Zoom by `k` keeping the point under (cx, cy) CSS pixels where it is. */
    const zoomAt = (k: number, cx: number, cy: number) => {
      const z = clampZoom(s.view.zoom * k)
      const wx = s.view.x + cx / s.view.zoom
      const wy = s.view.y + cy / s.view.zoom
      setView({ zoom: z, x: wx - cx / z, y: wy - cy / z })
    }

    const resize = () => {
      const el = wrap.current
      if (!el) return
      const w = el.clientWidth
      const dpr = Math.min(3, window.devicePixelRatio || 1)
      const h = isEndless() ? el.clientHeight : (w * pageSizeOf(s.props.page).height_pt) / pageSizeOf(s.props.page).width_pt
      if (w === s.cssW && h === s.cssH && dpr === s.dpr) return
      if (isEndless() && !s.viewReady && w > 0) {
        s.viewReady = true
        let stored: View | null
        try {
          stored = JSON.parse(localStorage.getItem(viewKey(s.props.page.id)) ?? "null") as View | null
        } catch {
          stored = null
        }
        // A new board opens with its origin (where templates are laid out) in the middle.
        s.view = stored && Number.isFinite(stored.x) && Number.isFinite(stored.y) && Number.isFinite(stored.zoom) ? { ...stored, zoom: clampZoom(stored.zoom) } : { x: -w / 2, y: -h / 2, zoom: 1 }
      }
      s.cssW = w
      s.cssH = h
      s.dpr = dpr
      for (const c of [baseRef.current, liveRef.current]) {
        if (!c) continue
        c.width = Math.max(1, Math.round(w * dpr))
        c.height = Math.max(1, Math.round(h * dpr))
      }
      s.renderer.invalidate()
      request()
    }
    s.resize = resize
    const ro = new ResizeObserver(resize)
    if (wrap.current) ro.observe(wrap.current)
    resize()

    // Theme changes swap the token values; web fonts arriving change text: redraw everything.
    const redrawAll = () => {
      s.renderer.invalidate()
      request()
    }
    const mo = new MutationObserver(redrawAll)
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] })
    void document.fonts?.ready.then(redrawAll)

    // --- Edits -----------------------------------------------------------------------------
    const setSelection = (sel: Selection) => {
      s.sel = sel
      request()
    }

    const baseStroke = (): StrokeV1 => {
      const p = s.props.pen
      const cap = new StrokeCapture({ tool: "pen", colour: p.penColour, thickness: p.penThickness, pressure: false, sensitivity: p.sensitivity, startedAt: Date.now() })
      cap.add(0, 0, 0.5, 0)
      return cap.preview()
    }

    const startEdit = (key: string) => {
      setSelection({ strokes: [], items: [key] })
      setEditing(key)
    }

    const placeItem = (at: XY) => {
      const { doc: d, pen: p } = s.props
      const z = topItemZ(d)
      let key: string
      if (p.tool === "sticky") key = addItem(d, newSticky(at, z, p.stickyColour))
      else if (p.tool === "text") key = addItem(d, newTextBox(at, z, INK_DESIGN_TOKEN[p.penColour] ?? "ink"))
      else key = addItem(d, newSticker(at, z, p.sticker))
      // Placed: switch to Select so it can be moved straight away; sticky notes and text open for typing.
      s.props.onPenChange?.({ tool: "lasso" })
      if (p.tool === "sticker") setSelection({ strokes: [], items: [key] })
      else startEdit(key)
    }

    const action = (a: "delete" | "copy" | "duplicate" | "paste" | "straighten" | "cut") => {
      const d = s.props.doc
      if (a === "paste") {
        const c = getClipboard()
        if (!c) return
        const offset = c.pageId === s.props.page.id ? 20 * UNITS_PER_PT : 0
        const r = pasteClip(d, c.data, offset, offset)
        if (r.ok) setSelection(r.value)
        else s.props.onError?.(r.message)
        return
      }
      if (isEmptySelection(s.sel)) return
      if (a === "copy" || a === "cut") {
        setClipboard(copySelection(d, s.sel), s.props.page.id)
        if (a === "cut") {
          deleteSelection(d, s.sel)
          setSelection(EMPTY_SELECTION)
        }
        updateOverlay()
      } else if (a === "duplicate") {
        const r = pasteClip(d, copySelection(d, s.sel), 20 * UNITS_PER_PT, 20 * UNITS_PER_PT)
        if (r.ok) setSelection(r.value)
        else s.props.onError?.(r.message)
      } else if (a === "delete") {
        deleteSelection(d, s.sel)
        setSelection(EMPTY_SELECTION)
      } else if (a === "straighten") {
        const keys = new Set(s.sel.strokes)
        const boxes = s.shapes.filter((x) => keys.has(x.key)).map((x) => ({ key: x.key, bounds: x.bounds }))
        patchStrokesEach(d, straightenLines(boxes, paperSpacing()))
      }
    }

    const paperSpacing = () => {
      const p = s.props.page
      return p.paper === "lined" || p.paper === "cornell" ? { paperSpacing: (p.paper_spacing_pt ?? DEFAULT_SPACING_PT[p.paper]) * UNITS_PER_PT } : {}
    }

    const recolour = (ink: string | null, item: string | null) => {
      const d = s.props.doc
      if (!s.model) return
      const byKey = new Map(s.model.items.map((i) => [i.key, i]))
      d.transact(() => {
        if (ink !== null) {
          // Ink colours apply to strokes, text boxes and stickers; sticky notes keep their paper.
          const items = s.sel.items.filter((k) => byKey.get(k)?.t === "text" || byKey.get(k)?.t === "sticker")
          const idx = inkColourIndex(ink)
          if (idx >= 0 && s.sel.strokes.length) recolourSelection(d, { strokes: s.sel.strokes, items: [] }, { ink: idx })
          for (const k of items) updateItem(d, k, { colour: INK_DESIGN_TOKEN[ink as InkColourToken] ?? "ink" })
        }
        if (item !== null) for (const k of s.sel.items) if (byKey.get(k)?.t === "sticky") updateItem(d, k, { colour: item })
      }, PAGE_LOCAL)
    }

    // --- Input ---------------------------------------------------------------------------
    const live = liveRef.current!
    const toUnits = (e: { clientX: number; clientY: number }): XY => {
      const rect = live.getBoundingClientRect()
      const k = cssPerPt()
      const o = origin()
      return { x: Math.round((o.x + (e.clientX - rect.left) / k) * UNITS_PER_PT), y: Math.round((o.y + (e.clientY - rect.top) / k) * UNITS_PER_PT) }
    }
    const samples = (e: PointerEvent): PointerEvent[] => {
      const list = typeof e.getCoalescedEvents === "function" ? e.getCoalescedEvents() : []
      return list.length ? list : [e]
    }

    const clearSnap = () => {
      if (s.snapTimer) clearTimeout(s.snapTimer)
      s.snapTimer = 0
    }
    const armSnap = () => {
      clearSnap()
      if (!s.props.pen.shapeSnap || s.props.pen.tool !== "pen") return
      s.snapTimer = setTimeout(() => {
        s.snapTimer = 0
        const cap = s.capture
        if (!cap || s.snapped) return
        const shape = recogniseShape(cap.points)
        if (shape) {
          s.snapped = shapeStroke(shape, cap.preview())
          drawLive()
        }
      }, SNAP_MS)
    }

    const startPointer = (e: PointerEvent) => {
      const p = s.props.pen
      const at = toUnits(e)
      if (s.space || p.tool === "hand" || e.button === 1) {
        if (isEndless()) {
          s.drag = { kind: "pan", client: { x: e.clientX, y: e.clientY }, view: { ...s.view } }
          setPanning(true)
        }
        return
      }
      if (p.tool === "eraser") {
        s.erasing = { path: [at], touched: new Set(), radius: eraserRadiusUnits(p.eraserThickness) }
        eraseAt()
      } else if (p.tool === "ruler") {
        s.ruler = { from: at, to: at }
      } else if (p.tool === "lasso") {
        const b = selBox()
        const pad = PAD_PT * UNITS_PER_PT
        if (b && at.x >= b.minX - pad && at.x <= b.maxX + pad && at.y >= b.minY - pad && at.y <= b.maxY + pad) {
          s.drag = { kind: "move", start: at, affine: translate(0, 0) }
        } else {
          const it = s.model ? hitItem(s.model.items, at) : null
          if (it) {
            setSelection({ strokes: [], items: [it.key] })
            s.drag = { kind: "move", start: at, affine: translate(0, 0) }
          } else s.lasso = [at]
        }
      } else if (p.tool === "sticky" || p.tool === "text" || p.tool === "sticker") {
        // Placed on release, so a tap places it and nothing happens on a cancelled touch.
        s.lasso = [at]
      } else {
        s.capture = new StrokeCapture({
          tool: p.tool,
          colour: p.tool === "highlighter" ? p.highlighterColour : p.penColour,
          thickness: p.tool === "highlighter" ? p.highlighterThickness : p.penThickness,
          pressure: e.pointerType === "pen",
          sensitivity: p.sensitivity,
          startedAt: Date.now(),
        })
        s.snapped = null
        s.snapAnchor = at
        addSamples(e)
        armSnap()
      }
      request()
    }
    const addSamples = (e: PointerEvent) => {
      for (const ev of samples(e)) {
        const u = toUnits(ev)
        if (s.capture && !s.snapped) s.capture.add(u.x, u.y, ev.pressure, ev.timeStamp)
        else if (s.erasing) s.erasing.path.push(u)
      }
    }
    const eraseAt = () => {
      const er = s.erasing
      if (!er) return
      const seg = er.path.slice(-Math.min(er.path.length, 6))
      for (const k of eraserHits(s.shapes, seg, er.radius)) er.touched.add(k)
    }

    const movePointer = (e: PointerEvent) => {
      const d = s.drag
      if (d?.kind === "pan") {
        setView({ ...d.view, x: d.view.x - (e.clientX - d.client.x) / d.view.zoom, y: d.view.y - (e.clientY - d.client.y) / d.view.zoom })
        return
      }
      const at = toUnits(e)
      if (d?.kind === "move") {
        d.affine = translate(at.x - d.start.x, at.y - d.start.y)
      } else if (s.ruler) {
        s.ruler.to = e.shiftKey ? snapAngle(s.ruler.from, at) : at
      } else if (s.lasso && s.props.pen.tool === "lasso") {
        s.lasso.push(at)
      } else if (s.capture) {
        addSamples(e)
        const a = s.snapAnchor
        if (a && Math.hypot(at.x - a.x, at.y - a.y) > 2 * UNITS_PER_PT) {
          s.snapAnchor = at
          if (!s.snapped) armSnap()
        }
      } else if (s.erasing) {
        addSamples(e)
        eraseAt()
      }
      request()
    }

    const endPointer = (e: PointerEvent, cancelled: boolean) => {
      const { doc: d, pen: p } = s.props
      const at = toUnits(e)
      clearSnap()
      const drag = s.drag
      s.drag = null
      if (drag?.kind === "pan") {
        setPanning(false)
        return request()
      }
      if (drag?.kind === "move") {
        const [, , , , dx, dy] = drag.affine
        if (!cancelled && (dx !== 0 || dy !== 0)) transformSelection(d, s.sel, drag.affine)
        return request()
      }
      if (s.capture) {
        const cap = s.capture
        const snapped = s.snapped
        s.capture = null
        s.snapped = null
        if (!cancelled && !snapped) addSamples(e)
        const stroke = cancelled ? null : (snapped ?? cap.build())
        if (stroke) {
          // Scribble to erase: a quick back-and-forth over ink erases what it covers instead of drawing.
          if (!snapped && p.tool === "pen" && p.scribbleErase && isScribble(stroke.points)) {
            const targets = scribbleTargets(stroke.points, s.shapes, stroke.width / 2 + 2 * UNITS_PER_PT)
            if (targets.length) {
              eraseStrokes(d, targets)
              return request()
            }
          }
          const r = addStroke(d, stroke)
          if (!r.ok) s.props.onError?.(r.error === "page_full" ? "This page is full. Add a new page." : "Couldn't save that stroke.")
        }
      } else if (s.erasing) {
        const er = s.erasing
        s.erasing = null
        if (!cancelled && er.touched.size && s.model) {
          const byKey = new Map(s.model.strokes.map((rs) => [rs.key, rs]))
          if (p.eraserMode === "stroke") eraseStrokes(d, [...er.touched])
          else {
            d.transact(() => {
              const gone: string[] = []
              for (const key of er.touched) {
                const rs = byKey.get(key)
                if (!rs) continue
                // Fully rubbed out: erase the stroke, so compaction can drop its bytes.
                if (erasedShape(rs, er.path, er.radius).length === 0) gone.push(key)
                else for (const cut of cutsForStroke(rs, er.path, er.radius)) cutStroke(d, key, cut)
              }
              if (gone.length) eraseStrokes(d, gone)
            }, PAGE_LOCAL)
          }
        }
      } else if (s.ruler) {
        const { from, to } = s.ruler
        s.ruler = null
        if (!cancelled && Math.hypot(to.x - from.x, to.y - from.y) >= 2 * UNITS_PER_PT) {
          const r = addStroke(d, lineStroke(from, to, baseStroke()))
          if (!r.ok) s.props.onError?.("This page is full. Add a new page.")
        }
      } else if (s.lasso) {
        const path = s.lasso
        s.lasso = null
        if (!cancelled) {
          let len = 0
          for (let i = 1; i < path.length; i++) len += Math.hypot(path[i]!.x - path[i - 1]!.x, path[i]!.y - path[i - 1]!.y)
          const tap = len < TAP_PT * UNITS_PER_PT
          if (p.tool === "sticky" || p.tool === "text" || p.tool === "sticker") {
            if (tap) placeItem(at)
          } else if (tap) {
            const it = s.model ? hitItem(s.model.items, at) : null
            const key = it ? null : hitStroke(s.shapes, at, TAP_PT * UNITS_PER_PT)
            setSelection(it ? { strokes: [], items: [it.key] } : key ? { strokes: [key], items: [] } : EMPTY_SELECTION)
          } else if (s.model) setSelection(lassoHits(path, s.shapes, s.model.items))
        }
      }
      request()
    }

    const cancelGesture = () => {
      clearSnap()
      s.capture = null
      s.snapped = null
      s.erasing = null
      s.ruler = null
      s.lasso = null
      if (s.drag?.kind !== "pan") s.drag = null
      s.palm.reset()
    }

    const onDown = (e: PointerEvent) => {
      if (e.pointerType === "mouse" && e.button !== 0 && e.button !== 1) return
      if (e.pointerType === "touch") s.touches.set(e.pointerId, { x: e.clientX, y: e.clientY })
      // Two fingers on a whiteboard: pinch to zoom and pan, never draw.
      if (isEndless() && s.touches.size >= 2) {
        e.preventDefault()
        cancelGesture()
        const [a, b] = [...s.touches.values()] as [XY, XY]
        const rect = live.getBoundingClientRect()
        s.pinch = { dist: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)), mid: { x: (a.x + b.x) / 2 - rect.left, y: (a.y + b.y) / 2 - rect.top }, view: { ...s.view } }
        s.drag = null
        request()
        return
      }
      if (s.props.readOnly) return
      if (s.pinch) return
      // After a pen is used, a finger on a whiteboard pans it (palm rejection still stops drawing).
      if (isEndless() && e.pointerType === "touch" && s.palm.fingersScroll) {
        s.drag = { kind: "pan", client: { x: e.clientX, y: e.clientY }, view: { ...s.view } }
        s.dragPointer = e.pointerId
        return
      }
      const verdict = s.palm.down(e.pointerId, e.pointerType)
      setFingersScroll(s.palm.fingersScroll)
      if (verdict === "ignore") return
      e.preventDefault()
      if (verdict === "replace") cancelGesture()
      if (verdict === "replace") s.palm.down(e.pointerId, e.pointerType)
      try {
        live.setPointerCapture(e.pointerId)
      } catch {
        // Synthetic events in tests have no active pointer to capture.
      }
      startPointer(e)
    }
    const onMove = (e: PointerEvent) => {
      if (e.pointerType === "touch" && s.touches.has(e.pointerId)) s.touches.set(e.pointerId, { x: e.clientX, y: e.clientY })
      if (s.pinch && s.touches.size >= 2) {
        e.preventDefault()
        const [a, b] = [...s.touches.values()] as [XY, XY]
        const rect = live.getBoundingClientRect()
        const mid = { x: (a.x + b.x) / 2 - rect.left, y: (a.y + b.y) / 2 - rect.top }
        const v = s.pinch.view
        const z = clampZoom((v.zoom * Math.hypot(a.x - b.x, a.y - b.y)) / s.pinch.dist)
        // The board point that was under the fingers' midpoint stays under it.
        const wx = v.x + s.pinch.mid.x / v.zoom
        const wy = v.y + s.pinch.mid.y / v.zoom
        setView({ zoom: z, x: wx - mid.x / z, y: wy - mid.y / z })
        return
      }
      if (s.drag?.kind === "pan" && s.dragPointer === e.pointerId) {
        movePointer(e)
        return
      }
      if (!s.palm.owns(e.pointerId)) {
        if (s.props.pen.tool === "eraser" && e.pointerType !== "touch") {
          s.hover = toUnits(e)
          drawLive()
        }
        return
      }
      e.preventDefault()
      movePointer(e)
    }
    const onUpOrCancel = (e: PointerEvent, cancelled: boolean) => {
      s.touches.delete(e.pointerId)
      if (s.pinch) {
        if (s.touches.size < 2) s.pinch = null
        s.palm.up(e.pointerId)
        return
      }
      if (s.drag?.kind === "pan" && s.dragPointer === e.pointerId) {
        s.drag = null
        s.dragPointer = -1
        setPanning(false)
        return
      }
      if (!s.palm.owns(e.pointerId)) return
      s.palm.up(e.pointerId)
      endPointer(e, cancelled)
    }
    const onUp = (e: PointerEvent) => onUpOrCancel(e, false)
    const onCancel = (e: PointerEvent) => onUpOrCancel(e, true)
    const onLeave = () => {
      s.hover = null
      drawLive()
    }
    const onDblClick = (e: MouseEvent) => {
      if (s.props.readOnly || s.props.pen.tool !== "lasso" || !s.model) return
      const it = hitItem(s.model.items, toUnits(e))
      if (it && (it.t === "sticky" || it.t === "text")) startEdit(it.key)
    }
    const onWheel = (e: WheelEvent) => {
      if (!isEndless()) return
      e.preventDefault()
      const rect = live.getBoundingClientRect()
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? rect.height : 1
      if (e.ctrlKey || e.metaKey) zoomAt(Math.exp((-e.deltaY * unit) / 300), e.clientX - rect.left, e.clientY - rect.top)
      else setView({ ...s.view, x: s.view.x + (e.deltaX * unit) / s.view.zoom, y: s.view.y + (e.deltaY * unit) / s.view.zoom })
    }

    const typing = (t: EventTarget | null) => {
      const el = t as HTMLElement | null
      return Boolean(el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable))
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (typing(e.target) || s.props.readOnly) return
      if (e.key === " " && isEndless()) {
        // Space on a focused button or switch presses it; it pans only when nothing else wants it.
        if ((e.target as HTMLElement | null)?.closest?.("button, a, select, [role=button], [role=radio], [role=switch], [role=tab]")) return
        if (!s.space) {
          s.space = true
          setPanning(true)
        }
        e.preventDefault()
        return
      }
      const mod = e.metaKey || e.ctrlKey
      const k = e.key.toLowerCase()
      if (mod && k === "v" && getClipboard()) {
        e.preventDefault()
        action("paste")
      } else if (isEmptySelection(s.sel)) return
      else if (e.key === "Delete" || e.key === "Backspace") {
        e.preventDefault()
        action("delete")
      } else if (e.key === "Escape") setSelection(EMPTY_SELECTION)
      else if (mod && k === "c") {
        e.preventDefault()
        action("copy")
      } else if (mod && k === "x") {
        e.preventDefault()
        action("cut")
      } else if (mod && k === "d") {
        e.preventDefault()
        action("duplicate")
      }
    }
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === " " && s.space) {
        s.space = false
        if (s.drag?.kind !== "pan") setPanning(false)
      }
    }

    // Selection handles (corners resize, the right edge rewraps handwriting).
    const startHandle = (e: React.PointerEvent, kind: "resize" | "rewrap", corner: Corner) => {
      const b = selBox()
      if (!b || !s.model) return
      e.preventDefault()
      e.stopPropagation()
      try {
        ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
      } catch {
        // Synthetic events in tests.
      }
      if (kind === "rewrap") {
        s.drag = { kind: "rewrap", left: b.minX, width: b.maxX - b.minX }
      } else {
        const anchor = { x: corner.left ? b.maxX : b.minX, y: corner.top ? b.maxY : b.minY }
        const start = { x: corner.left ? b.minX : b.maxX, y: corner.top ? b.minY : b.maxY }
        const byKey = new Map(s.model.items.map((i) => [i.key, i]))
        const single = s.sel.strokes.length === 0 && s.sel.items.length === 1 ? byKey.get(s.sel.items[0]!) : undefined
        s.drag = { kind: "resize", anchor, start, free: Boolean(single && single.t !== "sticker"), affine: translate(0, 0) }
      }
      request()
    }
    const moveHandle = (e: React.PointerEvent) => {
      const d = s.drag
      if (!d) return
      const at = toUnits(e)
      if (d.kind === "rewrap") d.width = Math.max(20 * UNITS_PER_PT, at.x - d.left)
      else if (d.kind === "resize") {
        const sx = (at.x - d.anchor.x) / (d.start.x - d.anchor.x || 1)
        const sy = (at.y - d.anchor.y) / (d.start.y - d.anchor.y || 1)
        const kx = Math.max(0.05, d.free ? sx : Math.max(sx, sy))
        const ky = Math.max(0.05, d.free ? sy : Math.max(sx, sy))
        d.affine = [kx, 0, 0, ky, d.anchor.x * (1 - kx), d.anchor.y * (1 - ky)]
      }
      request()
    }
    const endHandle = () => {
      const d = s.drag
      s.drag = null
      const doc_ = s.props.doc
      if (d?.kind === "resize" && (d.affine[0] !== 1 || d.affine[3] !== 1)) transformSelection(doc_, s.sel, d.affine, { scaleText: !d.free })
      else if (d?.kind === "rewrap") {
        const keys = new Set(s.sel.strokes)
        const boxes = s.shapes.filter((x) => keys.has(x.key)).map((x) => ({ key: x.key, bounds: x.bounds }))
        patchStrokesEach(doc_, rewrapParagraph(boxes, d.width, paperSpacing()))
      }
      request()
    }

    const contentCentre = (): XY => ({ x: s.view.x + s.cssW / 2 / s.view.zoom, y: s.view.y + s.cssH / 2 / s.view.zoom })
    s.api = {
      startHandle,
      moveHandle,
      endHandle,
      zoomBy: (k) => zoomAt(k, s.cssW / 2, s.cssH / 2),
      zoomReset: () => {
        const c = contentCentre()
        setView({ zoom: 1, x: c.x - s.cssW / 2, y: c.y - s.cssH / 2 })
      },
      fit: () => {
        if (!s.model) return
        const b = selectionBounds({ strokes: s.shapes.map((x) => x.key), items: s.model.items.map((i) => i.key) }, s.shapes, s.model.items)
        if (!b) return setView({ zoom: 1, x: -s.cssW / 2, y: -s.cssH / 2 })
        const w = (b.maxX - b.minX) / UNITS_PER_PT + 80
        const h = (b.maxY - b.minY) / UNITS_PER_PT + 80
        const z = clampZoom(Math.min(s.cssW / w, s.cssH / h, 2))
        const cx = (b.minX + b.maxX) / 2 / UNITS_PER_PT
        const cy = (b.minY + b.maxY) / 2 / UNITS_PER_PT
        setView({ zoom: z, x: cx - s.cssW / 2 / z, y: cy - s.cssH / 2 / z })
      },
      setSelection,
      action,
      recolour,
    }
    if (apiRef) apiRef.current = { centre: () => ({ x: Math.round(contentCentre().x * UNITS_PER_PT), y: Math.round(contentCentre().y * UNITS_PER_PT) }) }

    live.addEventListener("pointerdown", onDown)
    live.addEventListener("pointermove", onMove)
    live.addEventListener("pointerup", onUp)
    live.addEventListener("pointercancel", onCancel)
    live.addEventListener("pointerleave", onLeave)
    live.addEventListener("dblclick", onDblClick)
    const wheelTarget = wrap.current
    wheelTarget?.addEventListener("wheel", onWheel, { passive: false })
    document.addEventListener("keydown", onKeyDown)
    document.addEventListener("keyup", onKeyUp)
    request()

    return () => {
      s.resize = null
      s.api = null
      if (apiRef) apiRef.current = null
      doc.off("update", onUpdate)
      ro.disconnect()
      mo.disconnect()
      if (s.frame) cancelAnimationFrame(s.frame)
      if (saveViewTimer) {
        clearTimeout(saveViewTimer)
        saveView()
      }
      s.frame = 0
      cancelGesture()
      live.removeEventListener("pointerdown", onDown)
      live.removeEventListener("pointermove", onMove)
      live.removeEventListener("pointerup", onUp)
      live.removeEventListener("pointercancel", onCancel)
      live.removeEventListener("pointerleave", onLeave)
      live.removeEventListener("dblclick", onDblClick)
      wheelTarget?.removeEventListener("wheel", onWheel)
      document.removeEventListener("keydown", onKeyDown)
      document.removeEventListener("keyup", onKeyUp)
    }
    // apiRef is a stable ref object.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc])

  // Paper or size changed: resize the canvases and redraw everything.
  useEffect(() => {
    const s = st.current
    s.cssW = 0
    s.renderer.invalidate()
    s.resize?.()
  }, [page.paper, page.paper_spacing_pt, page.paper_colour, width_pt, height_pt, endless])

  // Leaving the Select tool drops the selection.
  useEffect(() => {
    if (pen.tool !== "lasso") st.current.api?.setSelection(EMPTY_SELECTION)
    st.current.request()
  }, [pen.tool])

  // Editing a text: redraw without the text under the field.
  useEffect(() => {
    st.current.renderer.invalidate()
    st.current.request()
  }, [editing])

  const highlighter = pen.tool === "highlighter"
  const placing = pen.tool === "sticky" || pen.tool === "text" || pen.tool === "sticker"
  const cursor = readOnly
    ? "default"
    : panning || pen.tool === "hand"
      ? "grab"
      : pen.tool === "eraser"
        ? "none"
        : pen.tool === "lasso"
          ? "default"
          : placing
            ? "copy"
            : "crosshair"
  const style: CSSProperties = endless
    ? { position: "relative", width: "100%", height: "min(72vh, 900px)", minHeight: 420, overflow: "hidden", overscrollBehavior: "contain" }
    : { position: "relative", width: "100%", aspectRatio: `${width_pt} / ${height_pt}` }
  const editItem = editing ? overlay.items.find((i) => i.key === editing) : undefined
  const sel = overlay.sel
  const api = st.current.api

  return (
    <div ref={wrap} className="nb-page" data-testid="page-canvas" data-page-id={page.id} data-tool={pen.tool} style={style}>
      <canvas ref={baseRef} aria-hidden style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }} />
      <canvas
        ref={liveRef}
        role="img"
        aria-label={readOnly ? label : `${label}. Draw with a pen, finger or mouse.`}
        style={{
          position: "absolute",
          inset: 0,
          width: "100%",
          height: "100%",
          touchAction: readOnly || (fingersScroll && !endless) ? "pan-x pan-y" : "none",
          cursor,
          mixBlendMode: highlighter ? (isDarkTheme() ? "screen" : "multiply") : "normal",
        }}
      />
      {overlay.box && !editing && api ? (
        <SelectionBar
          box={overlay.box}
          rewrapWidth={overlay.rewrapWidth}
          selection={sel}
          items={overlay.items}
          onHandleDown={(e, kind, corner) => api.startHandle(e, kind, corner)}
          onHandleMove={(e) => api.moveHandle(e)}
          onHandleUp={() => api.endHandle()}
          onAction={(a) => api.action(a)}
          onRecolour={(ink, item) => api.recolour(ink, item)}
          onEdit={(key) => setEditing(key)}
          bounds={{ w: wrap.current?.clientWidth ?? 0, h: wrap.current?.clientHeight ?? 0 }}
        />
      ) : null}
      {!overlay.box && pen.tool === "lasso" && overlay.canPaste && api ? (
        <button type="button" className="btn btn-secondary nb-float" style={{ left: 8, top: 8 }} onClick={() => api.action("paste")}>
          Paste
        </button>
      ) : null}
      {editItem ? (
        <TextEditor
          doc={doc}
          item={editItem}
          cssPerPt={overlay.cssPerPt}
          origin={overlay.origin}
          onDone={(empty) => {
            if (empty && editItem.t === "text") deleteItem(doc, editItem.key)
            setEditing(null)
          }}
        />
      ) : null}
      {endless && api ? <ZoomControls zoom={overlay.zoom} onZoomIn={() => api.zoomBy(1.25)} onZoomOut={() => api.zoomBy(0.8)} onReset={() => api.zoomReset()} onFit={() => api.fit()} /> : null}
      <ul className="sr-only" aria-label="Notes and stickers on this page">
        {overlay.items.map((it) => (
          <li key={it.key} data-item-kind={it.t}>
            {itemLabel(it)}
          </li>
        ))}
      </ul>
    </div>
  )
}
