import { ShapeCache, pageRenderModel, paperGeometry, pageSizeOf, type CachedStroke, type PageRenderModel, type RenderStroke, type Shape, type Stored } from "@personal/client"
import { UNITS_PER_PT } from "@personal/core"
import type * as Y from "yjs"
import { inkFill, isDarkTheme, tokenReader } from "./ink-colours"

/**
 * Draws one notebook page (paper as vector lines, then ink) into a 2D canvas context. Geometry
 * comes from the shared ShapeCache (outline minus cuts, cached per stroke); each stroke's Path2D
 * is cached on top of it, keyed by the cached shape's version. A redraw of an unchanged page is
 * therefore only fills. New strokes on top are drawn incrementally; anything else redraws.
 */

export type PageLike = Pick<Stored<"note_pages">, "paper" | "paper_spacing_pt" | "paper_colour" | "width_pt" | "height_pt">

/** Eraser preview: a stroke drawn with a different shape (partial erase), or hidden (null). */
export type Overrides = Map<string, Shape | null>

export type DrawStats = { strokes: number; cuts: number; ms: number }

export function shapePath(shape: Shape): Path2D {
  const p = new Path2D()
  for (const poly of shape) {
    for (const ring of poly) {
      if (ring.length < 3) continue
      p.moveTo(ring[0]![0], ring[0]![1])
      for (let i = 1; i < ring.length; i++) p.lineTo(ring[i]![0], ring[i]![1])
      p.closePath()
    }
  }
  return p
}

export class PageRenderer {
  readonly cache = new ShapeCache()
  private paths = new Map<string, { version: number; path: Path2D }>()
  /** Keys drawn by the last full or incremental pass, in z-order, with their versions. */
  private drawn: { key: string; version: number }[] = []
  private drawnSig = ""
  private model: PageRenderModel | null = null
  /** Set by the doc's update listener (see rendererFor). */
  modelDirty = true
  /** Geometry of the last draw, in z-order (the eraser hit-tests against it). */
  lastShapes: CachedStroke[] = []

  /** The page's render model, decoded again only after the doc changed. */
  modelOf(doc: Y.Doc): PageRenderModel {
    if (this.modelDirty || !this.model) {
      this.model = pageRenderModel(doc)
      this.modelDirty = false
    }
    return this.model
  }

  /** Cached geometry for every stroke of the model, in z-order. */
  shapes(model: PageRenderModel): CachedStroke[] {
    const out = model.strokes.map((rs) => this.cache.get(rs))
    const live = new Set(out.map((s) => s.key))
    this.cache.prune(live)
    for (const k of this.paths.keys()) if (!live.has(k)) this.paths.delete(k)
    return out
  }

  private pathFor(s: CachedStroke): Path2D {
    const hit = this.paths.get(s.key)
    if (hit && hit.version === s.version) return hit.path
    const path = shapePath(s.shape)
    this.paths.set(s.key, { version: s.version, path })
    return path
  }

  /**
   * Draw the page. `scale` is device pixels per point. Returns what was drawn. Incremental when
   * the only change since the last call is strokes added on top.
   */
  draw(ctx: CanvasRenderingContext2D, page: PageLike, model: PageRenderModel, scale: number, overrides?: Overrides): DrawStats {
    const t0 = performance.now()
    const shapes = this.shapes(model)
    this.lastShapes = shapes
    const sig = `${scale}|${page.paper}|${page.paper_spacing_pt ?? ""}|${page.paper_colour ?? ""}|${isDarkTheme()}`
    const token = tokenReader()
    const dark = isDarkTheme()
    const prefixOk =
      !overrides?.size &&
      sig === this.drawnSig &&
      this.drawn.length <= shapes.length &&
      this.drawn.every((d, i) => shapes[i]!.key === d.key && shapes[i]!.version === d.version)

    const ink = (from: number) => {
      ctx.save()
      ctx.setTransform(scale / UNITS_PER_PT, 0, 0, scale / UNITS_PER_PT, 0, 0)
      for (let i = from; i < shapes.length; i++) {
        const s = shapes[i]!
        const o = overrides?.get(s.key)
        if (o === null) continue
        ctx.globalAlpha = s.look.opacity
        ctx.globalCompositeOperation = s.look.multiply ? (dark ? "screen" : "multiply") : "source-over"
        ctx.fillStyle = inkFill(s.look, token)
        ctx.fill(o ? shapePath(o) : this.pathFor(s), "nonzero")
      }
      ctx.restore()
    }

    if (prefixOk) {
      ink(this.drawn.length)
    } else {
      drawPaper(ctx, page, scale, token)
      ink(0)
    }
    this.drawn = overrides?.size ? [] : shapes.map((s) => ({ key: s.key, version: s.version }))
    this.drawnSig = overrides?.size ? "" : sig
    let cuts = 0
    for (const rs of model.strokes) cuts += rs.cuts.length
    return { strokes: shapes.length, cuts, ms: performance.now() - t0 }
  }

  /** Compute geometry and paths ahead of time (a preloaded neighbour page), without drawing. */
  warm(model: PageRenderModel): void {
    for (const s of this.shapes(model)) this.pathFor(s)
  }

  /** Forget what was drawn, so the next draw is a full one (canvas resized or cleared). */
  invalidate(): void {
    this.drawn = []
    this.drawnSig = ""
  }
}

const renderers = new WeakMap<object, PageRenderer>()

/**
 * One renderer (geometry and Path2D caches) per open page doc, kept while the doc is open, so
 * flipping back to a page does not recompute its outlines.
 */
export function rendererFor(doc: Y.Doc): PageRenderer {
  let r = renderers.get(doc)
  if (!r) {
    const made = new PageRenderer()
    doc.on("update", () => {
      made.modelDirty = true
    })
    renderers.set(doc, made)
    r = made
  }
  return r
}

/** Paper colour and lines. `scale` = device pixels per point. */
export function drawPaper(ctx: CanvasRenderingContext2D, page: PageLike, scale: number, token: (name: string) => string): void {
  const { width_pt, height_pt } = pageSizeOf(page)
  ctx.save()
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.globalAlpha = 1
  ctx.globalCompositeOperation = "source-over"
  ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height)
  ctx.fillStyle = token(page.paper_colour ?? "surface")
  ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height)
  ctx.setTransform(scale, 0, 0, scale, 0, 0)
  const geo = paperGeometry(page.paper, width_pt, height_pt, page.paper_spacing_pt)
  const hair = Math.max(0.5, 1 / scale) // at least one device pixel
  for (const strong of [false, true]) {
    const lines = geo.lines.filter((l) => l.strong === strong)
    if (!lines.length) continue
    ctx.beginPath()
    for (const l of lines) {
      ctx.moveTo(l.x1, l.y1)
      ctx.lineTo(l.x2, l.y2)
    }
    ctx.strokeStyle = token(strong ? "line-control" : "line")
    ctx.lineWidth = strong ? hair * 1.5 : hair
    ctx.stroke()
  }
  if (geo.dots.length) {
    ctx.fillStyle = token("line-control")
    ctx.globalAlpha = 0.55
    ctx.beginPath()
    for (const d of geo.dots) {
      ctx.moveTo(d.x + geo.dotRadius, d.y)
      ctx.arc(d.x, d.y, geo.dotRadius, 0, Math.PI * 2)
    }
    ctx.fill()
  }
  ctx.restore()
}

/** Render a page once into a fresh canvas (thumbnails, presentation). */
export function renderPageToCanvas(canvas: HTMLCanvasElement, page: PageLike, model: PageRenderModel, cssWidth: number, dpr = 1, renderer = new PageRenderer()): DrawStats {
  const { width_pt, height_pt } = pageSizeOf(page)
  const scale = (cssWidth / width_pt) * dpr
  canvas.width = Math.max(1, Math.round(width_pt * scale))
  canvas.height = Math.max(1, Math.round(height_pt * scale))
  const ctx = canvas.getContext("2d")
  if (!ctx) return { strokes: 0, cuts: 0, ms: 0 }
  renderer.invalidate()
  return renderer.draw(ctx, page, model, scale)
}

export type { RenderStroke }
