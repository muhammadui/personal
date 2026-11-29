import {
  cutStroke,
  cutsForStroke,
  eraserHits,
  eraserRadiusUnits,
  eraseStrokes,
  addStroke,
  PalmRejection,
  PAGE_LOCAL,
  pageSizeOf,
  StrokeCapture,
  strokeLook,
  strokeOutline,
  subtractCuts,
  transformShape,
  type CachedStroke,
  type PageRenderModel,
  type RenderStroke,
  type Shape,
} from "@personal/client"
import { UNITS_PER_PT } from "@personal/core"
import { useEffect, useRef, useState } from "react"
import type * as Y from "yjs"
import { inkFill, isDarkTheme, tokenReader } from "./ink-colours"
import { PageRenderer, rendererFor, shapePath, type DrawStats, type Overrides, type PageLike } from "./page-renderer"
import type { PenState } from "./pen-settings"

type XY = { x: number; y: number }

type Props = {
  doc: Y.Doc
  page: PageLike & { id: string }
  pen: PenState
  /** Accessible name, e.g. "Page 2 of 5". */
  label: string
  readOnly?: boolean
  onError?: (message: string) => void
  /** After each draw (stroke count, timing). */
  onDrawn?: (stats: DrawStats) => void
}

/** The eraser's preview of one stroke: the outline minus its cuts and the drag so far. */
function erasedShape(rs: RenderStroke, path: XY[], radius: number): Shape {
  const outline = strokeOutline(rs.stroke, rs.patch?.widthScale ?? 1)
  const extra = cutsForStroke(rs, path, radius)
  const local = subtractCuts(outline, [...rs.cuts.map((c) => c.cut), ...extra]) ?? [[outline]]
  return transformShape(local, rs.patch?.affine)
}

/**
 * One notebook page you can draw on (R1-2): paper and ink on a base canvas, the stroke in
 * progress on a live canvas above it. Pointer Events with pressure; palm rejection (after a pen
 * is used, fingers scroll instead of drawing). Ink is added to the page's Yjs doc on pen-up; the
 * open doc saves it to the log and outbox off the drawing path.
 */
export function PageCanvas({ doc, page, pen, label, readOnly = false, onError, onDrawn }: Props) {
  const wrap = useRef<HTMLDivElement>(null)
  const baseRef = useRef<HTMLCanvasElement>(null)
  const liveRef = useRef<HTMLCanvasElement>(null)
  const [fingersScroll, setFingersScroll] = useState(false)
  const { width_pt, height_pt } = pageSizeOf(page)

  // Everything the event handlers need, kept in one ref so they never go stale.
  const st = useRef({
    renderer: new PageRenderer(),
    model: null as PageRenderModel | null,
    shapes: [] as CachedStroke[],
    frame: 0,
    cssW: 0,
    dpr: 1,
    palm: new PalmRejection(),
    capture: null as StrokeCapture | null,
    erasing: null as { path: XY[]; touched: Set<string>; radius: number } | null,
    hover: null as XY | null,
    resize: null as (() => void) | null,
    mountedAt: 0,
    firstPaint: false,
    props: { doc, page, pen, readOnly, onError, onDrawn },
  })
  st.current.props = { doc, page, pen, readOnly, onError, onDrawn }

  useEffect(() => {
    const s = st.current
    s.renderer = rendererFor(doc)
    s.renderer.invalidate()
    s.model = null
    // The doc is loaded when this runs: first paint is measured from here (plan section 11).
    s.mountedAt = performance.now()
    s.firstPaint = false

    const scale = () => (s.cssW * s.dpr) / pageSizeOf(s.props.page).width_pt

    const drawLive = () => {
      const canvas = liveRef.current
      const ctx = canvas?.getContext("2d")
      if (!canvas || !ctx) return
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      ctx.clearRect(0, 0, canvas.width, canvas.height)
      const k = scale() / UNITS_PER_PT
      const token = tokenReader()
      if (s.capture && s.capture.points.length) {
        const preview = s.capture.preview()
        const look = strokeLook({ key: "", stroke: preview, patch: null, cuts: [] })
        ctx.setTransform(k, 0, 0, k, 0, 0)
        ctx.globalAlpha = look.opacity
        ctx.fillStyle = inkFill(look, token)
        ctx.fill(shapePath([[strokeOutline(preview, 1, false)]]), "nonzero")
        ctx.globalAlpha = 1
      }
      const cursor = s.erasing ? s.erasing.path[s.erasing.path.length - 1] : s.props.pen.tool === "eraser" ? s.hover : null
      if (cursor && !s.props.readOnly) {
        const r = eraserRadiusUnits(s.props.pen.eraserThickness)
        ctx.setTransform(k, 0, 0, k, 0, 0)
        ctx.beginPath()
        ctx.arc(cursor.x, cursor.y, r, 0, Math.PI * 2)
        ctx.lineWidth = 1.5 / k
        ctx.strokeStyle = token("line-control")
        ctx.stroke()
      }
    }

    const render = () => {
      s.frame = 0
      const canvas = baseRef.current
      const ctx = canvas?.getContext("2d")
      if (!canvas || !ctx || s.cssW === 0) return
      s.model = s.renderer.modelOf(s.props.doc)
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
      const stats = s.renderer.draw(ctx, s.props.page, s.model, scale(), overrides)
      s.shapes = s.renderer.lastShapes
      wrap.current?.setAttribute("data-strokes", String(stats.strokes))
      wrap.current?.setAttribute("data-draw-ms", stats.ms.toFixed(1))
      if (!s.firstPaint) {
        s.firstPaint = true
        wrap.current?.setAttribute("data-first-paint-ms", (performance.now() - s.mountedAt).toFixed(1))
      }
      wrap.current?.setAttribute("data-cuts", String(stats.cuts))
      drawLive()
      s.props.onDrawn?.(stats)
    }
    const request = () => {
      if (!s.frame) s.frame = requestAnimationFrame(render)
    }

    const onUpdate = () => request()
    doc.on("update", onUpdate)

    const resize = () => {
      const el = wrap.current
      if (!el) return
      const w = el.clientWidth
      const dpr = Math.min(3, window.devicePixelRatio || 1)
      if (w === s.cssW && dpr === s.dpr) return
      s.cssW = w
      s.dpr = dpr
      const h = (w * pageSizeOf(s.props.page).height_pt) / pageSizeOf(s.props.page).width_pt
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

    // Theme changes swap the token values: redraw everything.
    const mo = new MutationObserver(() => {
      s.renderer.invalidate()
      request()
    })
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] })

    // --- Input ---------------------------------------------------------------------------
    const live = liveRef.current!
    const toUnits = (e: PointerEvent): XY => {
      const rect = live.getBoundingClientRect()
      const size = pageSizeOf(s.props.page)
      return { x: ((e.clientX - rect.left) / rect.width) * size.width_pt * UNITS_PER_PT, y: ((e.clientY - rect.top) / rect.height) * size.height_pt * UNITS_PER_PT }
    }
    const samples = (e: PointerEvent): PointerEvent[] => {
      const list = typeof e.getCoalescedEvents === "function" ? e.getCoalescedEvents() : []
      return list.length ? list : [e]
    }

    const startStroke = (e: PointerEvent) => {
      const p = s.props.pen
      if (p.tool === "eraser") {
        s.erasing = { path: [toUnits(e)], touched: new Set(), radius: eraserRadiusUnits(p.eraserThickness) }
        eraseAt()
      } else {
        s.capture = new StrokeCapture({
          tool: p.tool,
          colour: p.tool === "highlighter" ? p.highlighterColour : p.penColour,
          thickness: p.tool === "highlighter" ? p.highlighterThickness : p.penThickness,
          pressure: e.pointerType === "pen",
          sensitivity: p.sensitivity,
          startedAt: Date.now(),
        })
        addSamples(e)
      }
      request()
    }
    const addSamples = (e: PointerEvent) => {
      for (const ev of samples(e)) {
        const u = toUnits(ev)
        if (s.capture) s.capture.add(u.x, u.y, ev.pressure, ev.timeStamp)
        else if (s.erasing) s.erasing.path.push(u)
      }
    }
    const eraseAt = () => {
      const er = s.erasing
      if (!er) return
      const seg = er.path.slice(-Math.min(er.path.length, 6))
      for (const k of eraserHits(s.shapes, seg, er.radius)) er.touched.add(k)
    }

    const onDown = (e: PointerEvent) => {
      if (s.props.readOnly || (e.pointerType === "mouse" && e.button !== 0)) return
      const verdict = s.palm.down(e.pointerId, e.pointerType)
      setFingersScroll(s.palm.fingersScroll)
      if (verdict === "ignore") return
      e.preventDefault()
      if (verdict === "replace") {
        s.capture = null
        s.erasing = null
      }
      try {
        live.setPointerCapture(e.pointerId)
      } catch {
        // Synthetic events in tests have no active pointer to capture.
      }
      startStroke(e)
    }
    const onMove = (e: PointerEvent) => {
      if (!s.palm.owns(e.pointerId)) {
        if (s.props.pen.tool === "eraser" && e.pointerType !== "touch") {
          s.hover = toUnits(e)
          drawLive()
        }
        return
      }
      e.preventDefault()
      addSamples(e)
      if (s.erasing) eraseAt()
      request()
    }
    const finish = (e: PointerEvent, cancelled: boolean) => {
      if (!s.palm.owns(e.pointerId)) return
      s.palm.up(e.pointerId)
      const { doc: d, pen: p } = s.props
      if (s.capture) {
        const cap = s.capture
        s.capture = null
        if (!cancelled) addSamples(e)
        const stroke = cancelled ? null : cap.build()
        if (stroke) {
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
      }
      request()
    }
    const onUp = (e: PointerEvent) => finish(e, false)
    const onCancel = (e: PointerEvent) => finish(e, true)
    const onLeave = () => {
      s.hover = null
      drawLive()
    }

    live.addEventListener("pointerdown", onDown)
    live.addEventListener("pointermove", onMove)
    live.addEventListener("pointerup", onUp)
    live.addEventListener("pointercancel", onCancel)
    live.addEventListener("pointerleave", onLeave)
    request()

    return () => {
      s.resize = null
      doc.off("update", onUpdate)
      ro.disconnect()
      mo.disconnect()
      if (s.frame) cancelAnimationFrame(s.frame)
      s.frame = 0
      s.capture = null
      s.erasing = null
      s.palm.reset()
      live.removeEventListener("pointerdown", onDown)
      live.removeEventListener("pointermove", onMove)
      live.removeEventListener("pointerup", onUp)
      live.removeEventListener("pointercancel", onCancel)
      live.removeEventListener("pointerleave", onLeave)
    }
  }, [doc])

  // Paper or size changed: resize the canvases and redraw everything.
  useEffect(() => {
    const s = st.current
    s.cssW = 0
    s.renderer.invalidate()
    s.resize?.()
  }, [page.paper, page.paper_spacing_pt, page.paper_colour, width_pt, height_pt])

  const highlighter = pen.tool === "highlighter"
  return (
    <div
      ref={wrap}
      className="nb-page"
      data-testid="page-canvas"
      data-page-id={page.id}
      style={{ position: "relative", width: "100%", aspectRatio: `${width_pt} / ${height_pt}` }}
    >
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
          touchAction: readOnly || fingersScroll ? "pan-x pan-y" : "none",
          cursor: readOnly ? "default" : pen.tool === "eraser" ? "none" : "crosshair",
          mixBlendMode: highlighter ? (isDarkTheme() ? "screen" : "multiply") : "normal",
        }}
      />
    </div>
  )
}
