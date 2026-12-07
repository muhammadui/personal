import { ITEM_LINE_HEIGHT, STICKY_PADDING_PT, STICKER_GRID, STICKER_STROKE, stickerFor, TEXT_FONT_PT, STICKY_FONT_PT, wrapText, type RenderItem } from "@personal/client"
import { UNITS_PER_PT } from "@personal/core"

/**
 * Draws page items (R1-7, R1-8) into a canvas: sticky notes, text boxes and stickers. Shared by
 * the page on screen, thumbnails and presentation, so they all look the same. Colours are design
 * tokens; text uses the app font. Coordinates: `scale` device pixels per point, `origin` the
 * point at the canvas's top-left corner.
 */

export const ITEM_FONT = `"Plus Jakarta Sans Variable", "Plus Jakarta Sans", system-ui, sans-serif`
/** A sticky note's corner radius, in points (radius-sm). */
const STICKY_RADIUS_PT = 4

export type ItemBox = { x: number; y: number; w: number; h: number }

export type ItemDrawOptions = {
  scale: number
  origin: { x: number; y: number }
  token: (name: string) => string
  /** Items drawn at another box (a lasso move or resize in progress). */
  boxes?: ReadonlyMap<string, ItemBox>
  /** Draw this item without its text (it is being edited in a text field on top). */
  hideTextOf?: string | null
}

const stickerPaths = new Map<string, Path2D[]>()
function pathsFor(id: string | null): Path2D[] {
  const s = stickerFor(id)
  let p = stickerPaths.get(s.id)
  if (!p) {
    p = s.paths.map((d) => new Path2D(d))
    stickerPaths.set(s.id, p)
  }
  return p
}

const wrapCache = new Map<string, string[]>()
function wrapped(ctx: CanvasRenderingContext2D, text: string, widthPx: number, font: string): string[] {
  const key = `${font}|${Math.round(widthPx)}|${text}`
  let lines = wrapCache.get(key)
  if (!lines) {
    ctx.font = font
    lines = wrapText(text, Math.max(1, widthPx), (s) => ctx.measureText(s).width)
    if (wrapCache.size > 500) wrapCache.clear()
    wrapCache.set(key, lines)
  }
  return lines
}

/** Font size in points of an item's text. */
export function itemFontPt(it: Pick<RenderItem, "t" | "font_pt">): number {
  return it.font_pt ?? (it.t === "sticky" ? STICKY_FONT_PT : TEXT_FONT_PT)
}

/** Inner padding of an item's text, in points. */
export function itemPaddingPt(it: Pick<RenderItem, "t">): number {
  return it.t === "sticky" ? STICKY_PADDING_PT : 0
}

export function drawItems(ctx: CanvasRenderingContext2D, items: readonly RenderItem[], o: ItemDrawOptions): void {
  if (!items.length) return
  ctx.save()
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.globalAlpha = 1
  ctx.globalCompositeOperation = "source-over"
  const px = (u: number, origin: number) => (u / UNITS_PER_PT - origin) * o.scale
  for (const it of items) {
    const b = o.boxes?.get(it.key) ?? it
    const x = px(b.x, o.origin.x)
    const y = px(b.y, o.origin.y)
    const w = (b.w / UNITS_PER_PT) * o.scale
    const h = (b.h / UNITS_PER_PT) * o.scale
    if (x > ctx.canvas.width || y > ctx.canvas.height || x + w < 0 || y + h < 0) continue
    if (it.t === "sticky") {
      ctx.beginPath()
      ctx.roundRect(x, y, w, h, STICKY_RADIUS_PT * o.scale)
      ctx.fillStyle = o.token(it.colour ?? "note-sand")
      ctx.fill()
      ctx.lineWidth = Math.max(1, o.scale * 0.5)
      ctx.strokeStyle = o.token("line")
      ctx.stroke()
      if (it.text && o.hideTextOf !== it.key) drawText(ctx, it, x, y, w, h, o.scale, o.token("ink"))
    } else if (it.t === "text") {
      if (it.text && o.hideTextOf !== it.key) drawText(ctx, it, x, y, w, h, o.scale, o.token(it.colour ?? "ink"))
    } else if (it.t === "sticker") {
      const s = stickerFor(it.sticker)
      const k = Math.min(w, h) / STICKER_GRID
      ctx.save()
      ctx.translate(x + (w - STICKER_GRID * k) / 2, y + (h - STICKER_GRID * k) / 2)
      ctx.scale(k, k)
      ctx.lineWidth = STICKER_STROKE
      ctx.lineCap = "round"
      ctx.lineJoin = "round"
      const colour = o.token(it.colour ?? s.colour)
      ctx.strokeStyle = colour
      ctx.fillStyle = colour
      for (const p of pathsFor(it.sticker)) {
        if (s.fill) ctx.fill(p)
        ctx.stroke(p)
      }
      ctx.restore()
    } else {
      // Images arrive with file storage (R3); until then a placeholder keeps the space.
      ctx.fillStyle = o.token("surface-sunken")
      ctx.fillRect(x, y, w, h)
      ctx.strokeStyle = o.token("line")
      ctx.strokeRect(x, y, w, h)
    }
  }
  ctx.restore()
}

function drawText(ctx: CanvasRenderingContext2D, it: RenderItem, x: number, y: number, w: number, h: number, scale: number, colour: string) {
  const fontPx = itemFontPt(it) * scale
  if (fontPx < 1.5) return // too small to read at this zoom
  const pad = itemPaddingPt(it) * scale
  const font = `500 ${fontPx}px ${ITEM_FONT}`
  const lines = wrapped(ctx, it.text ?? "", w - 2 * pad, font)
  const lineH = fontPx * ITEM_LINE_HEIGHT
  ctx.save()
  ctx.beginPath()
  ctx.rect(x, y, w, h)
  ctx.clip()
  ctx.font = font
  ctx.fillStyle = colour
  ctx.textBaseline = "alphabetic"
  let ty = y + pad + (lineH - fontPx) / 2 + fontPx * 0.8
  for (const line of lines) {
    if (ty - fontPx > y + h) break
    ctx.fillText(line, x + pad, ty)
    ty += lineH
  }
  ctx.restore()
}

/** An accessible name for an item ("Sticky note: Buy milk"). */
export function itemLabel(it: RenderItem): string {
  const text = (it.text ?? "").trim()
  if (it.t === "sticky") return text ? `Sticky note: ${text}` : "Empty sticky note"
  if (it.t === "text") return text ? `Text: ${text}` : "Empty text box"
  if (it.t === "sticker") return `${stickerFor(it.sticker).label} sticker`
  return "Picture"
}
