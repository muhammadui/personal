import {
  contentFrame,
  endlessPaperGeometry,
  isEndless,
  ShapeCache,
  pageRenderModel,
  paperGeometry,
  pageSizeOf,
  type CachedStroke,
  type PageRenderModel,
  type RenderItem,
  type RenderStroke,
  type Shape,
  type Stored,
} from "@personal/client"
import { UNITS_PER_PT } from "@personal/core"
import type * as Y from "yjs"
import { inkFill, isDarkTheme, tokenReader } from "./ink-colours"
import { drawItems, type ItemBox } from "./item-draw"

/**
 * Draws one notebook page or whiteboard (paper as vector lines, items under the ink, the ink,
 * then items over it) into a 2D canvas context. Geometry comes from the shared ShapeCache
 * (outline minus cuts, cached per stroke); each stroke's Path2D is cached on top of it, keyed by
 * the cached shape's version. A redraw of an unchanged page is therefore only fills. New strokes
 * on top are drawn incrementally; anything else redraws. On an endless board only what is in
 * view is drawn.
 */

export type PageLike = Pick<Stored<"note_pages">, "paper" | "paper_spacing_pt" | "paper_colour" | "width_pt" | "height_pt">

/** Eraser and lasso previews: a stroke drawn with a different shape, or hidden (null). */
export type Overrides = Map<string, Shape | null>

export type DrawStats = { strokes: number; cuts: number; ms: number }

export type DrawOptions = {
  overrides?: Overrides
  /** Items drawn at another box (lasso move or resize in progress). */
  itemBoxes?: ReadonlyMap<string, ItemBox>
  /** The point at the canvas's top-left corner (endless boards pan); default the page corner. */
  origin?: { x: number; y: number }
  /** An item being edited in a text field: its text is not drawn. */
  hideTextOf?: string | null
}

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

function itemsSig(items: readonly RenderItem[]): string {
  let s = ""
  for (const it of items) s += `${it.key}:${it.x},${it.y},${it.w},${it.h},${it.colour},${it.font_pt},${it.layer},${it.sticker},${it.text}|`
  return s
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
  /** Geometry of the last draw, in z-order (the eraser and lasso hit-test against it). */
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
  draw(ctx: CanvasRenderingContext2D, page: PageLike, model: PageRenderModel, scale: number, opts: DrawOptions = {}): DrawStats {
    const t0 = performance.now()
    const shapes = this.shapes(model)
    this.lastShapes = shapes
    const origin = opts.origin ?? { x: 0, y: 0 }
    const overrides = opts.overrides
    const token = tokenReader()
    const dark = isDarkTheme()
    const under = model.items.filter((i) => i.layer === "under")
    const over = model.items.filter((i) => i.layer === "over")
    const transient = Boolean(overrides?.size || opts.itemBoxes?.size || opts.hideTextOf)
    const sig = `${scale}|${origin.x},${origin.y}|${page.paper}|${page.paper_spacing_pt ?? ""}|${page.paper_colour ?? ""}|${dark}|${itemsSig(model.items)}`
    const prefixOk =
      !transient &&
      over.length === 0 &&
      sig === this.drawnSig &&
      this.drawn.length <= shapes.length &&
      this.drawn.every((d, i) => shapes[i]!.key === d.key && shapes[i]!.version === d.version)

    // What is in view, in units (strokes outside it are skipped).
    const view = {
      minX: origin.x * UNITS_PER_PT,
      minY: origin.y * UNITS_PER_PT,
      maxX: (origin.x + ctx.canvas.width / scale) * UNITS_PER_PT,
      maxY: (origin.y + ctx.canvas.height / scale) * UNITS_PER_PT,
    }
    const k = scale / UNITS_PER_PT
    const ink = (from: number) => {
      ctx.save()
      ctx.setTransform(k, 0, 0, k, -origin.x * scale, -origin.y * scale)
      for (let i = from; i < shapes.length; i++) {
        const s = shapes[i]!
        const o = overrides?.get(s.key)
        if (o === null) continue
        if (!o && (s.bounds.maxX < view.minX || s.bounds.minX > view.maxX || s.bounds.maxY < view.minY || s.bounds.minY > view.maxY)) continue
        ctx.globalAlpha = s.look.opacity
        ctx.globalCompositeOperation = s.look.multiply ? (dark ? "screen" : "multiply") : "source-over"
        ctx.fillStyle = inkFill(s.look, token)
        ctx.fill(o ? shapePath(o) : this.pathFor(s), "nonzero")
      }
      ctx.restore()
    }
    const itemOpts = { scale, origin, token, ...(opts.itemBoxes ? { boxes: opts.itemBoxes } : {}), hideTextOf: opts.hideTextOf ?? null }

    if (prefixOk) {
      ink(this.drawn.length)
    } else {
      drawPaper(ctx, page, scale, token, origin)
      drawItems(ctx, under, itemOpts)
      ink(0)
      drawItems(ctx, over, itemOpts)
    }
    this.drawn = transient ? [] : shapes.map((s) => ({ key: s.key, version: s.version }))
    this.drawnSig = transient ? "" : sig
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

/** Paper colour and lines. `scale` = device pixels per point; `origin` = the point at the top-left corner. */
export function drawPaper(ctx: CanvasRenderingContext2D, page: PageLike, scale: number, token: (name: string) => string, origin = { x: 0, y: 0 }): void {
  const { width_pt, height_pt } = pageSizeOf(page)
  ctx.save()
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.globalAlpha = 1
  ctx.globalCompositeOperation = "source-over"
  ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height)
  ctx.fillStyle = token(page.paper_colour ?? "surface")
  ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height)
  ctx.setTransform(scale, 0, 0, scale, -origin.x * scale, -origin.y * scale)
  const geo = isEndless(page)
    ? endlessPaperGeometry(page.paper, { x: origin.x, y: origin.y, w: ctx.canvas.width / scale, h: ctx.canvas.height / scale }, page.paper_spacing_pt)
    : paperGeometry(page.paper, width_pt, height_pt, page.paper_spacing_pt)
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
    const r = Math.max(geo.dotRadius, 0.6 / scale)
    for (const d of geo.dots) {
      ctx.moveTo(d.x + r, d.y)
      ctx.arc(d.x, d.y, r, 0, Math.PI * 2)
    }
    ctx.fill()
  }
  ctx.restore()
}

/** The frame a page is shown in when printed or presented: the page itself, or an endless board's content. */
export function frameOf(page: PageLike, model: PageRenderModel, renderer: PageRenderer): { x: number; y: number; width_pt: number; height_pt: number } {
  if (!isEndless(page)) return { x: 0, y: 0, ...pageSizeOf(page) }
  return contentFrame(renderer.shapes(model), model.items)
}

/** Render a page once into a fresh canvas (thumbnails, presentation). An endless board shows all its content. */
export function renderPageToCanvas(canvas: HTMLCanvasElement, page: PageLike, model: PageRenderModel, cssWidth: number, dpr = 1, renderer = new PageRenderer()): DrawStats {
  const frame = frameOf(page, model, renderer)
  const scale = (cssWidth / frame.width_pt) * dpr
  canvas.width = Math.max(1, Math.round(frame.width_pt * scale))
  canvas.height = Math.max(1, Math.round(frame.height_pt * scale))
  const ctx = canvas.getContext("2d")
  if (!ctx) return { strokes: 0, cuts: 0, ms: 0 }
  renderer.invalidate()
  return renderer.draw(ctx, page, model, scale, { origin: { x: frame.x, y: frame.y } })
}

export type { RenderStroke }
