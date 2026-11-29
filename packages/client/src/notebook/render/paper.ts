import type { Paper } from "../notebook"

/**
 * Paper styles as vector geometry in PDF points (R1-3), drawn the same way on canvas, in PDF
 * export and (later) on phones. Lines use the `line` design token; Cornell's dividers are a
 * little stronger (`line-control`).
 */

export type PaperLine = { x1: number; y1: number; x2: number; y2: number; strong: boolean }
export type PaperGeometry = { lines: PaperLine[]; dots: { x: number; y: number }[]; dotRadius: number }

export const PAPERS: readonly { value: Paper; label: string }[] = [
  { value: "blank", label: "Blank" },
  { value: "lined", label: "Lined" },
  { value: "grid", label: "Grid" },
  { value: "dotted", label: "Dotted" },
  { value: "cornell", label: "Cornell" },
]

/** Default spacing per paper, in points (lined ≈ 8 mm college rule, grid and dots ≈ 6 mm). */
export const DEFAULT_SPACING_PT: Record<Paper, number> = { blank: 0, lined: 22, grid: 17, dotted: 17, cornell: 22 }

/** Cornell layout (a classic Cornell page, scaled to the page): header, cue column, summary. */
export function cornellLayout(width: number, height: number) {
  return { header: Math.min(72, height * 0.09), cue: Math.min(170, width * 0.3), summary: height - Math.min(150, height * 0.18) }
}

export function paperGeometry(paper: Paper, width: number, height: number, spacingPt?: number | null): PaperGeometry {
  const out: PaperGeometry = { lines: [], dots: [], dotRadius: 0.9 }
  const s = Math.max(4, spacingPt ?? DEFAULT_SPACING_PT[paper] ?? 20)
  if (paper === "blank" || width <= 0 || height <= 0) return out
  if (paper === "lined") {
    for (let y = s * 3; y < height - s / 2; y += s) out.lines.push({ x1: 0, y1: y, x2: width, y2: y, strong: false })
    return out
  }
  if (paper === "grid") {
    for (let y = s; y < height; y += s) out.lines.push({ x1: 0, y1: y, x2: width, y2: y, strong: false })
    for (let x = s; x < width; x += s) out.lines.push({ x1: x, y1: 0, x2: x, y2: height, strong: false })
    return out
  }
  if (paper === "dotted") {
    for (let y = s; y < height; y += s) for (let x = s; x < width; x += s) out.dots.push({ x, y })
    return out
  }
  // Cornell
  const { header, cue, summary } = cornellLayout(width, height)
  out.lines.push({ x1: 0, y1: header, x2: width, y2: header, strong: true })
  out.lines.push({ x1: cue, y1: header, x2: cue, y2: summary, strong: true })
  out.lines.push({ x1: 0, y1: summary, x2: width, y2: summary, strong: true })
  for (let y = header + s; y < summary - s / 3; y += s) out.lines.push({ x1: cue, y1: y, x2: width, y2: y, strong: false })
  return out
}

/**
 * A whiteboard's page is endless (no size stored). Until the tiled whiteboard (R1-8) it is drawn
 * as one large board of this size.
 */
export const WHITEBOARD_BOARD = { width_pt: 1600, height_pt: 1200 } as const

export function pageSizeOf(page: { width_pt?: number | null; height_pt?: number | null }): { width_pt: number; height_pt: number } {
  return page.width_pt && page.height_pt ? { width_pt: page.width_pt, height_pt: page.height_pt } : WHITEBOARD_BOARD
}
