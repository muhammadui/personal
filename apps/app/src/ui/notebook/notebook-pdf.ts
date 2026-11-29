import { INK_DESIGN_TOKEN, ShapeCache, listPages, loadDoc, pageRenderModel, pageSizeOf, paperGeometry, shapeToSvgPath, type Stored, type Store } from "@personal/client"
import { UNITS_PER_PT } from "@personal/core"
import { BlendMode, PDFDocument, rgb } from "pdf-lib"
import { hexChannels, lightToken } from "./ink-colours"

const colour = (token: string) => {
  const [r, g, b] = hexChannels(lightToken(token))
  return rgb(r, g, b)
}

/**
 * Export a notebook to PDF on the device (R0-3 for handwriting; plan 7.4): one PDF page per live
 * page, at the page's own size in points. Paper is vector lines, ink is the same outline minus
 * cuts the screen draws (vector paths), the highlighter blends with Multiply. Colours are the
 * design tokens' light values. Page docs are loaded one at a time; a locked notebook needs its key.
 */
export async function notebookPdf(store: Store, note: Stored<"notes">, key?: CryptoKey): Promise<Uint8Array> {
  const pdf = await PDFDocument.create()
  pdf.setTitle(note.title || "Untitled notebook")
  pdf.setCreator("Personal")
  pdf.setProducer("Personal")
  const pages = await listPages(store, note.id)
  for (const p of pages) {
    const { width_pt: w, height_pt: h } = pageSizeOf(p)
    const page = pdf.addPage([w, h])
    if (p.paper_colour) page.drawRectangle({ x: 0, y: 0, width: w, height: h, color: colour(p.paper_colour) })
    const geo = paperGeometry(p.paper, w, h, p.paper_spacing_pt)
    for (const l of geo.lines) {
      page.drawLine({ start: { x: l.x1, y: h - l.y1 }, end: { x: l.x2, y: h - l.y2 }, thickness: l.strong ? 0.75 : 0.5, color: colour(l.strong ? "line-control" : "line") })
    }
    for (const d of geo.dots) page.drawCircle({ x: d.x, y: h - d.y, size: geo.dotRadius, color: colour("line-control"), opacity: 0.55 })

    const doc = await loadDoc(store, p.id, key)
    const cache = new ShapeCache()
    for (const rs of pageRenderModel(doc).strokes) {
      const s = cache.get(rs)
      const d = shapeToSvgPath(s.shape)
      if (!d) continue
      const fill = s.look.rgba ? rgb(s.look.rgba[0] / 255, s.look.rgba[1] / 255, s.look.rgba[2] / 255) : colour(INK_DESIGN_TOKEN[s.look.colour] ?? "ink")
      page.drawSvgPath(d, { x: 0, y: h, scale: 1 / UNITS_PER_PT, color: fill, opacity: s.look.opacity, blendMode: s.look.multiply ? BlendMode.Multiply : BlendMode.Normal })
    }
    doc.destroy()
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
