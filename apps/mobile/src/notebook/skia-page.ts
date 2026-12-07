import {
  endlessPaperGeometry,
  isEndless,
  ITEM_LINE_HEIGHT,
  pageSizeOf,
  paperGeometry,
  STICKER_GRID,
  STICKER_STROKE,
  stickerFor,
  STICKY_FONT_PT,
  STICKY_PADDING_PT,
  strokeLook,
  TEXT_FONT_PT,
  wrapText,
  type Bounds,
  type CachedStroke,
  type CanvasFrame,
  type ItemBox,
  type PageGeometry,
  type PageLike,
  type RenderItem,
  type View,
} from "@personal/client"
import { UNITS_PER_PT } from "@personal/core"
import { BlendMode, ClipOp, PaintStyle, Skia, StrokeCap, StrokeJoin, type SkCanvas, type SkFont, type SkPaint, type SkPath, type SkPicture, type SkTypeface } from "@shopify/react-native-skia"
import { inkFill } from "./ink-colours"
import { hairlinePt, ringsSvg, shapeSvg, visibleRect } from "./skia-geometry"

/**
 * Draws a notebook page or whiteboard with Skia (R1-2..R1-8 on the phone). Geometry comes from
 * the shared code (perfect-freehand outline minus cuts, patch applied: `ShapeCache`), so the ink is
 * the same shape as on the web canvas and in PDF export; this file only turns it into Skia paths
 * and paints. Everything is recorded as pictures in page points, so panning and zooming only
 * change the transform the pictures are drawn with:
 *   paper   (page card and lines; again when the zoom or, on a whiteboard, the view changes)
 *   content (items under the ink, the ink, items over it; again only when the page changes)
 *   live    (the stroke being drawn, the lasso, the eraser circle; every move)
 *   chrome  (the selection box and handles, in screen points)
 */

export type ItemFonts = { font: (pt: number) => SkFont | null }

const SCALE = 1 / UNITS_PER_PT
/** A sticky note's corner radius, in points (radius-sm). */
const STICKY_RADIUS_PT = 4
/** The page card's corner radius on screen (radius-lg). */
const PAGE_RADIUS_PX = 8

export function makeItemFonts(typeface: SkTypeface | null): ItemFonts {
  const cache = new Map<number, SkFont>()
  return {
    font(pt) {
      if (!typeface) return null
      const size = Math.round(pt * 10) / 10
      let f = cache.get(size)
      if (!f) {
        f = Skia.Font(typeface, size)
        cache.set(size, f)
      }
      return f
    },
  }
}

const stickerPaths = new Map<string, SkPath[]>()
function stickerPathsFor(id: string | null): SkPath[] {
  const s = stickerFor(id)
  let p = stickerPaths.get(s.id)
  if (!p) {
    p = s.paths.map((d) => Skia.Path.MakeFromSVGString(d)).filter((x): x is SkPath => x !== null)
    stickerPaths.set(s.id, p)
  }
  return p
}

function paint(colour: string, opts: { style?: "fill" | "stroke"; width?: number; alpha?: number; blend?: BlendMode } = {}): SkPaint {
  const p = Skia.Paint()
  p.setAntiAlias(true)
  p.setColor(Skia.Color(colour))
  if (opts.alpha !== undefined && opts.alpha < 1) p.setAlphaf(opts.alpha)
  if (opts.style === "stroke") {
    p.setStyle(PaintStyle.Stroke)
    p.setStrokeWidth(opts.width ?? 1)
  }
  if (opts.blend !== undefined) p.setBlendMode(opts.blend)
  return p
}

export function itemFontPt(it: Pick<RenderItem, "t" | "font_pt">): number {
  return it.font_pt ?? (it.t === "sticky" ? STICKY_FONT_PT : TEXT_FONT_PT)
}

export function itemPaddingPt(it: Pick<RenderItem, "t">): number {
  return it.t === "sticky" ? STICKY_PADDING_PT : 0
}

/** The height (points) a text box needs for its text at its width, with the same wrapping as the drawing. */
export function textHeightPt(it: Pick<RenderItem, "t" | "font_pt" | "w">, text: string, fonts: ItemFonts): number | null {
  const fontPt = itemFontPt(it)
  const font = fonts.font(fontPt)
  if (!font) return null
  const pad = itemPaddingPt(it)
  const lines = wrapText(text, Math.max(1, it.w / UNITS_PER_PT - 2 * pad), (s) => font.measureText(s).width)
  return lines.length * fontPt * ITEM_LINE_HEIGHT + 2 * pad + 4
}

export type DrawContext = { token: (name: string) => string; dark: boolean; fonts: ItemFonts }

export class SkiaPage {
  private paths = new Map<string, { version: number; path: SkPath | null }>()

  constructor(geometry: PageGeometry) {
    geometry.onPrune = (live) => {
      for (const k of this.paths.keys()) if (!live.has(k)) this.paths.delete(k)
    }
  }

  private pathFor(s: CachedStroke): SkPath | null {
    const hit = this.paths.get(s.key)
    if (hit && hit.version === s.version) return hit.path
    const path = Skia.Path.MakeFromSVGString(shapeSvg(s.shape))
    this.paths.set(s.key, { version: s.version, path })
    return path
  }

  /** Build every stroke's path ahead of time (a preloaded neighbour page). */
  warm(shapes: readonly CachedStroke[]): void {
    for (const s of shapes) this.pathFor(s)
  }

  /** Page card or board background and its paper lines, in points. */
  recordPaper(page: PageLike, view: View, size: { w: number; h: number }, pixelRatio: number, ctx: DrawContext): SkPicture {
    const rec = Skia.PictureRecorder()
    const canvas = rec.beginRecording(Skia.XYWHRect(-1e7, -1e7, 2e7, 2e7))
    const bg = ctx.token(page.paper_colour ?? "surface")
    const hair = hairlinePt(view.zoom, pixelRatio)
    let geo
    if (isEndless(page)) {
      const r = visibleRect(view, size)
      canvas.drawRect(Skia.XYWHRect(r.x - 1, r.y - 1, r.w + 2, r.h + 2), paint(bg))
      geo = endlessPaperGeometry(page.paper, r, page.paper_spacing_pt)
    } else {
      const { width_pt, height_pt } = pageSizeOf(page)
      const card = Skia.RRectXY(Skia.XYWHRect(0, 0, width_pt, height_pt), PAGE_RADIUS_PX / view.zoom, PAGE_RADIUS_PX / view.zoom)
      canvas.drawRRect(card, paint(bg))
      canvas.drawRRect(card, paint(ctx.token("line"), { style: "stroke", width: hair }))
      geo = paperGeometry(page.paper, width_pt, height_pt, page.paper_spacing_pt)
    }
    for (const strong of [false, true]) {
      const p = paint(ctx.token(strong ? "line-control" : "line"), { style: "stroke", width: strong ? hair * 1.5 : hair })
      for (const l of geo.lines) if (l.strong === strong) canvas.drawLine(l.x1, l.y1, l.x2, l.y2, p)
    }
    if (geo.dots.length) {
      const p = paint(ctx.token("line-control"), { alpha: 0.55 })
      const r = Math.max(geo.dotRadius, 0.6 / (view.zoom * pixelRatio))
      for (const d of geo.dots) canvas.drawCircle(d.x, d.y, r, p)
    }
    return rec.finishRecordingAsPicture()
  }

  /** Items and ink, in points. A notebook page is clipped to its paper, as on the web. */
  recordContent(frame: Pick<CanvasFrame, "model" | "shapes" | "overrides" | "itemBoxes">, page: PageLike, ctx: DrawContext, hideTextOf: string | null): SkPicture {
    const rec = Skia.PictureRecorder()
    const canvas = rec.beginRecording(Skia.XYWHRect(-1e7, -1e7, 2e7, 2e7))
    if (!isEndless(page)) {
      const { width_pt, height_pt } = pageSizeOf(page)
      canvas.clipRect(Skia.XYWHRect(0, 0, width_pt, height_pt), ClipOp.Intersect, true)
    }
    const boxes = frame.itemBoxes
    const under = frame.model.items.filter((i) => i.layer === "under")
    const over = frame.model.items.filter((i) => i.layer === "over")
    this.drawItems(canvas, under, ctx, boxes, hideTextOf)
    canvas.save()
    canvas.scale(SCALE, SCALE)
    for (const s of frame.shapes) {
      const o = frame.overrides?.get(s.key)
      if (o === null) continue
      const path = o ? Skia.Path.MakeFromSVGString(shapeSvg(o)) : this.pathFor(s)
      if (!path) continue
      canvas.drawPath(path, paint(inkFill(s.look, ctx.token), { alpha: s.look.opacity, ...(s.look.multiply ? { blend: ctx.dark ? BlendMode.Screen : BlendMode.Multiply } : {}) }))
    }
    canvas.restore()
    this.drawItems(canvas, over, ctx, boxes, hideTextOf)
    return rec.finishRecordingAsPicture()
  }

  /** The stroke being drawn, the lasso and the eraser, in points. */
  recordLive(frame: CanvasFrame, ctx: DrawContext): SkPicture | null {
    if (!frame.live.length && !frame.lasso && !frame.eraser) return null
    const rec = Skia.PictureRecorder()
    const canvas = rec.beginRecording(Skia.XYWHRect(-1e7, -1e7, 2e7, 2e7))
    const k = frame.view.zoom * SCALE // screen points per unit
    canvas.save()
    canvas.scale(SCALE, SCALE)
    for (const l of frame.live) {
      const path = Skia.Path.MakeFromSVGString(ringsSvg(l.rings))
      if (!path) continue
      const look = strokeLook({ key: "", stroke: l.stroke, patch: null, cuts: [] })
      canvas.drawPath(path, paint(inkFill(look, ctx.token), { alpha: look.opacity, ...(look.multiply ? { blend: ctx.dark ? BlendMode.Screen : BlendMode.Multiply } : {}) }))
    }
    if (frame.lasso && frame.lasso.length > 1) {
      const b = Skia.PathBuilder.Make()
      b.moveTo(frame.lasso[0]!.x, frame.lasso[0]!.y)
      for (const p of frame.lasso) b.lineTo(p.x, p.y)
      const p = paint(ctx.token("brand-blue"), { style: "stroke", width: 1.5 / k })
      p.setPathEffect(Skia.PathEffect.MakeDash([6 / k, 4 / k], 0))
      canvas.drawPath(b.build(), p)
    }
    if (frame.eraser) canvas.drawCircle(frame.eraser.at.x, frame.eraser.at.y, frame.eraser.radius, paint(ctx.token("line-control"), { style: "stroke", width: 1.5 / k }))
    canvas.restore()
    return rec.finishRecordingAsPicture()
  }

  private drawItems(canvas: SkCanvas, items: readonly RenderItem[], ctx: DrawContext, boxes: ReadonlyMap<string, ItemBox> | null, hideTextOf: string | null): void {
    for (const it of items) {
      const b = boxes?.get(it.key) ?? it
      const x = b.x * SCALE
      const y = b.y * SCALE
      const w = b.w * SCALE
      const h = b.h * SCALE
      if (it.t === "sticky") {
        const rr = Skia.RRectXY(Skia.XYWHRect(x, y, w, h), STICKY_RADIUS_PT, STICKY_RADIUS_PT)
        canvas.drawRRect(rr, paint(ctx.token(it.colour ?? "note-sand")))
        canvas.drawRRect(rr, paint(ctx.token("line"), { style: "stroke", width: 0.5 }))
        if (it.text && hideTextOf !== it.key) this.drawText(canvas, it, x, y, w, h, ctx.token("ink"), ctx.fonts)
      } else if (it.t === "text") {
        if (it.text && hideTextOf !== it.key) this.drawText(canvas, it, x, y, w, h, ctx.token(it.colour ?? "ink"), ctx.fonts)
      } else if (it.t === "sticker") {
        const s = stickerFor(it.sticker)
        const k = Math.min(w, h) / STICKER_GRID
        canvas.save()
        canvas.translate(x + (w - STICKER_GRID * k) / 2, y + (h - STICKER_GRID * k) / 2)
        canvas.scale(k, k)
        const colour = ctx.token(it.colour ?? s.colour)
        const stroke = paint(colour, { style: "stroke", width: STICKER_STROKE })
        stroke.setStrokeCap(StrokeCap.Round)
        stroke.setStrokeJoin(StrokeJoin.Round)
        const fill = paint(colour)
        for (const p of stickerPathsFor(it.sticker)) {
          if (s.fill) canvas.drawPath(p, fill)
          canvas.drawPath(p, stroke)
        }
        canvas.restore()
      } else {
        // Images arrive with file storage (R3); until then a placeholder keeps the space.
        canvas.drawRect(Skia.XYWHRect(x, y, w, h), paint(ctx.token("surface-sunken")))
        canvas.drawRect(Skia.XYWHRect(x, y, w, h), paint(ctx.token("line"), { style: "stroke", width: 0.5 }))
      }
    }
  }

  private drawText(canvas: SkCanvas, it: RenderItem, x: number, y: number, w: number, h: number, colour: string, fonts: ItemFonts): void {
    const fontPt = itemFontPt(it)
    const font = fonts.font(fontPt)
    if (!font) return
    const pad = itemPaddingPt(it)
    const lines = wrapText(it.text ?? "", Math.max(1, w - 2 * pad), (s) => font.measureText(s).width)
    const lineH = fontPt * ITEM_LINE_HEIGHT
    canvas.save()
    canvas.clipRect(Skia.XYWHRect(x, y, w, h), ClipOp.Intersect, true)
    const p = paint(colour)
    let ty = y + pad + (lineH - fontPt) / 2 + fontPt * 0.8
    for (const line of lines) {
      if (ty - fontPt > y + h) break
      if (line) canvas.drawText(line, x + pad, ty, p, font)
      ty += lineH
    }
    canvas.restore()
  }
}

/** The selection box, its handles and the rewrap preview, in screen points. */
export function recordChrome(box: Bounds | null, rewrapWidth: number | null, handwriting: boolean, toScreen: (u: { x: number; y: number }) => { x: number; y: number }, zoom: number, token: (name: string) => string): SkPicture | null {
  if (!box) return null
  const rec = Skia.PictureRecorder()
  const canvas = rec.beginRecording(Skia.XYWHRect(-1e5, -1e5, 2e5, 2e5))
  const a = toScreen({ x: box.minX, y: box.minY })
  const c = toScreen({ x: box.maxX, y: box.maxY })
  const blue = token("brand-blue")
  const dash = paint(blue, { style: "stroke", width: 1.5 })
  dash.setPathEffect(Skia.PathEffect.MakeDash([6, 4], 0))
  canvas.drawRRect(Skia.RRectXY(Skia.XYWHRect(a.x - 4, a.y - 4, c.x - a.x + 8, c.y - a.y + 8), 4, 4), dash)
  if (rewrapWidth !== null) {
    const w = rewrapWidth * SCALE * zoom
    const p = paint(token("text-accent"), { style: "stroke", width: 1.5 })
    p.setPathEffect(Skia.PathEffect.MakeDash([6, 4], 0))
    canvas.drawRRect(Skia.RRectXY(Skia.XYWHRect(a.x, a.y - 4, w, c.y - a.y + 8), 4, 4), p)
  }
  const fill = paint(token("surface"))
  const ring = paint(blue, { style: "stroke", width: 2 })
  const handle = (cx: number, cy: number, w: number, h: number) => {
    const rr = Skia.RRectXY(Skia.XYWHRect(cx - w / 2, cy - h / 2, w, h), 2, 2)
    canvas.drawRRect(rr, fill)
    canvas.drawRRect(rr, ring)
  }
  for (const [x, y] of [
    [a.x - 4, a.y - 4],
    [c.x + 4, a.y - 4],
    [a.x - 4, c.y + 4],
    [c.x + 4, c.y + 4],
  ] as const)
    handle(x, y, 14, 14)
  if (handwriting) handle(a.x + (rewrapWidth !== null ? rewrapWidth * SCALE * zoom : c.x - a.x) + 4, (a.y + c.y) / 2, 10, 28)
  return rec.finishRecordingAsPicture()
}
