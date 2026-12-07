import {
  contentFrame,
  endlessPaperGeometry,
  INK_DESIGN_TOKEN,
  isEndless,
  ITEM_LINE_HEIGHT,
  listPages,
  loadDoc,
  pageRenderModel,
  pageSizeOf,
  paperGeometry,
  ShapeCache,
  shapeToSvgPath,
  STICKER_GRID,
  STICKER_STROKE,
  stickerFor,
  wrapText,
  type RenderItem,
  type Stored,
  type Store,
} from "@personal/client"
import { UNITS_PER_PT } from "@personal/core"
import { BlendMode, LineCapStyle, PDFDocument, rgb, StandardFonts, type PDFFont, type PDFPage } from "pdf-lib"
import { hexChannels, lightToken } from "./ink-colours"
import { itemFontPt, itemPaddingPt } from "./item-draw"

const colour = (token: string) => {
  const [r, g, b] = hexChannels(lightToken(token))
  return rgb(r, g, b)
}

/** The built-in PDF font only has Latin-1 glyphs: anything else prints as "?". */
export function pdfSafeText(text: string): string {
  return text.replace(/\r\n?/g, "\n").replace(/[^\n\x20-\x7E\xA0-\xFF]/g, "?")
}

type Frame = { x: number; y: number; w: number; h: number }

/** One page item, drawn as on screen: sticky notes, text boxes and stickers (vector). */
function drawItem(page: PDFPage, it: RenderItem, f: Frame, font: PDFFont) {
  const x = it.x / UNITS_PER_PT - f.x
  const top = it.y / UNITS_PER_PT - f.y
  const w = it.w / UNITS_PER_PT
  const h = it.h / UNITS_PER_PT
  const y = f.h - top - h
  if (it.t === "sticky") {
    page.drawRectangle({ x, y, width: w, height: h, color: colour(it.colour ?? "note-sand"), borderColor: colour("line"), borderWidth: 0.5 })
  } else if (it.t === "sticker") {
    const s = stickerFor(it.sticker)
    const k = Math.min(w, h) / STICKER_GRID
    const c = colour(it.colour ?? s.colour)
    const ox = x + (w - STICKER_GRID * k) / 2
    const oy = f.h - top - (h - STICKER_GRID * k) / 2
    for (const d of s.paths) {
      page.drawSvgPath(d, { x: ox, y: oy, scale: k, borderColor: c, borderWidth: STICKER_STROKE, borderLineCap: LineCapStyle.Round, ...(s.fill ? { color: c } : {}) })
    }
    return
  } else if (it.t === "image") {
    page.drawRectangle({ x, y, width: w, height: h, color: colour("surface-sunken"), borderColor: colour("line"), borderWidth: 0.5 })
    return
  }
  const text = pdfSafeText(it.text ?? "")
  if (!text.trim()) return
  const size = itemFontPt(it)
  const pad = itemPaddingPt(it)
  const lines = wrapText(text, Math.max(1, w - 2 * pad), (s) => font.widthOfTextAtSize(s, size))
  const lineH = size * ITEM_LINE_HEIGHT
  let baseline = f.h - top - pad - (lineH - size) / 2 - size * 0.8
  const ink = colour(it.t === "sticky" ? "ink" : (it.colour ?? "ink"))
  for (const line of lines) {
    if (f.h - baseline - size > top + h) break
    if (line) page.drawText(line, { x: x + pad, y: baseline, size, font, color: ink })
    baseline -= lineH
  }
}

/**
 * Export a notebook to PDF on the device (R0-3 for handwriting; plan 7.4): one PDF page per live
 * page, at the page's own size in points. Paper is vector lines, ink is the same outline minus
 * cuts the screen draws (vector paths), the highlighter blends with Multiply. Items (R1-7, R1-8)
 * are drawn under or over the ink as on screen; their text uses Helvetica. A whiteboard becomes
 * one page that fits everything on it. Colours are the design tokens' light values. Page docs
 * are loaded one at a time; a locked notebook needs its key.
 */
export async function notebookPdf(store: Store, note: Stored<"notes">, key?: CryptoKey): Promise<Uint8Array> {
  const pdf = await PDFDocument.create()
  pdf.setTitle(note.title || "Untitled notebook")
  pdf.setCreator("Personal")
  pdf.setProducer("Personal")
  const font = await pdf.embedFont(StandardFonts.Helvetica)
  const pages = await listPages(store, note.id)
  for (const p of pages) {
    const doc = await loadDoc(store, p.id, key)
    const model = pageRenderModel(doc)
    doc.destroy()
    const cache = new ShapeCache()
    const shapes = model.strokes.map((rs) => cache.get(rs))
    let f: Frame
    if (isEndless(p)) {
      const c = contentFrame(shapes, model.items)
      f = { x: c.x, y: c.y, w: c.width_pt, h: c.height_pt }
    } else {
      const s = pageSizeOf(p)
      f = { x: 0, y: 0, w: s.width_pt, h: s.height_pt }
    }
    const page = pdf.addPage([f.w, f.h])
    if (p.paper_colour) page.drawRectangle({ x: 0, y: 0, width: f.w, height: f.h, color: colour(p.paper_colour) })
    const geo = isEndless(p) ? endlessPaperGeometry(p.paper, { x: f.x, y: f.y, w: f.w, h: f.h }, p.paper_spacing_pt) : paperGeometry(p.paper, f.w, f.h, p.paper_spacing_pt)
    const ox = isEndless(p) ? f.x : 0
    const oy = isEndless(p) ? f.y : 0
    for (const l of geo.lines) {
      page.drawLine({ start: { x: l.x1 - ox, y: f.h - (l.y1 - oy) }, end: { x: l.x2 - ox, y: f.h - (l.y2 - oy) }, thickness: l.strong ? 0.75 : 0.5, color: colour(l.strong ? "line-control" : "line") })
    }
    for (const d of geo.dots) page.drawCircle({ x: d.x - ox, y: f.h - (d.y - oy), size: geo.dotRadius, color: colour("line-control"), opacity: 0.55 })

    for (const it of model.items) if (it.layer === "under") drawItem(page, it, f, font)
    for (const s of shapes) {
      const d = shapeToSvgPath(s.shape)
      if (!d) continue
      const fill = s.look.rgba ? rgb(s.look.rgba[0] / 255, s.look.rgba[1] / 255, s.look.rgba[2] / 255) : colour(INK_DESIGN_TOKEN[s.look.colour] ?? "ink")
      page.drawSvgPath(d, { x: -f.x, y: f.h + f.y, scale: 1 / UNITS_PER_PT, color: fill, opacity: s.look.opacity, blendMode: s.look.multiply ? BlendMode.Multiply : BlendMode.Normal })
    }
    for (const it of model.items) if (it.layer !== "under") drawItem(page, it, f, font)
  }
  return pdf.save()
}

export function pdfFileName(title: string): string {
  const base = (title || "Notebook").replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 80) || "Notebook"
  return `${base}.pdf`
}

export function downloadBytes(name: string, bytes: Uint8Array, type: string): void {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type }))
  const a = document.createElement("a")
  a.href = url
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}
