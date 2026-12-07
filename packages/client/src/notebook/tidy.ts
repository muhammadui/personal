import { composeAffine, type Affine } from "@personal/core"
import type { Bounds } from "./render/outline"

/**
 * Tidy handwriting (R1-6): straighten and evenly space the selected lines, and rewrap a selected
 * paragraph to a new width. The result is one transform per stroke (patches), so the original
 * ink is kept and Undo brings it back; nothing is recognised as text.
 *
 * This is the simple heuristic version. Its limits:
 * - it expects horizontal, left-to-right writing;
 * - a "line" is strokes whose vertical extents overlap; lines that touch (tall loops, descenders
 *   reaching the next line) can merge into one;
 * - a "word" is strokes separated by a gap wider than 0.45 line heights; tight or very loose
 *   handwriting can split or join words wrongly;
 * - rewrap treats the selection as one paragraph and never breaks inside a word; drawings mixed
 *   into the text are moved as if they were words.
 */

export type StrokeBox = { key: string; bounds: Bounds }

const cx = (b: Bounds) => (b.minX + b.maxX) / 2
const cy = (b: Bounds) => (b.minY + b.maxY) / 2
const height = (b: Bounds) => b.maxY - b.minY

function median(values: number[]): number {
  if (!values.length) return 0
  const s = [...values].sort((a, b) => a - b)
  const m = Math.floor(s.length / 2)
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2
}

export type Line = { boxes: StrokeBox[]; minY: number; maxY: number; minX: number; maxX: number }

/**
 * Group strokes into lines, top to bottom. A stroke joins a line when the vertical overlap is at
 * least half of the smaller of the two heights. Within a line strokes are sorted left to right.
 */
export function groupLines(boxes: readonly StrokeBox[]): Line[] {
  const sorted = [...boxes].filter((b) => Number.isFinite(b.bounds.minX)).sort((a, b) => cy(a.bounds) - cy(b.bounds))
  const lines: Line[] = []
  for (const box of sorted) {
    const b = box.bounds
    let best: Line | null = null
    let bestOverlap = 0
    for (const line of lines) {
      const overlap = Math.min(line.maxY, b.maxY) - Math.max(line.minY, b.minY)
      const need = 0.5 * Math.max(1, Math.min(height(b), line.maxY - line.minY))
      if (overlap >= need && overlap > bestOverlap) {
        best = line
        bestOverlap = overlap
      }
    }
    if (best) {
      best.boxes.push(box)
      best.minY = Math.min(best.minY, b.minY)
      best.maxY = Math.max(best.maxY, b.maxY)
      best.minX = Math.min(best.minX, b.minX)
      best.maxX = Math.max(best.maxX, b.maxX)
    } else lines.push({ boxes: [box], minY: b.minY, maxY: b.maxY, minX: b.minX, maxX: b.maxX })
  }
  for (const l of lines) l.boxes.sort((a, b) => a.bounds.minX - b.bounds.minX)
  return lines.sort((a, b) => (a.minY + a.maxY) / 2 - (b.minY + b.maxY) / 2)
}

const translate = (dx: number, dy: number): Affine => [1, 0, 0, 1, dx, dy]
/** Rotate by `a` radians about (x, y). */
function rotateAbout(a: number, x: number, y: number): Affine {
  const c = Math.cos(a)
  const s = Math.sin(a)
  return [c, s, -s, c, x - c * x + s * y, y - s * x - c * y]
}

/** The slope of a line of writing: least squares through stroke centres, weighted by width. */
function slope(line: Line): number {
  let sw = 0
  let sx = 0
  let sy = 0
  for (const { bounds: b } of line.boxes) {
    const w = Math.max(1, b.maxX - b.minX)
    sw += w
    sx += w * cx(b)
    sy += w * cy(b)
  }
  const mx = sx / sw
  const my = sy / sw
  let num = 0
  let den = 0
  for (const { bounds: b } of line.boxes) {
    const w = Math.max(1, b.maxX - b.minX)
    num += w * (cx(b) - mx) * (cy(b) - my)
    den += w * (cx(b) - mx) ** 2
  }
  if (den === 0 || line.boxes.length < 2) return 0
  // Never "straighten" by more than 20°: steeper than that is a drawing, not a sloped line.
  return Math.max(-0.364, Math.min(0.364, num / den))
}

export type TidyOptions = {
  /** Distance between lines, in units. Default: 1.6 × the median line height (or the paper's line spacing when given). */
  spacing?: number
  /** Ruled paper line spacing, in units: lines snap to whole multiples of it. */
  paperSpacing?: number
}

function linePitch(lines: Line[], opts: TidyOptions): number {
  const h = median(lines.map((l) => l.maxY - l.minY))
  if (opts.spacing) return opts.spacing
  if (opts.paperSpacing && opts.paperSpacing > 0) return opts.paperSpacing * Math.max(1, Math.ceil((h * 1.1) / opts.paperSpacing))
  return Math.max(1, Math.round(h * 1.6))
}

/**
 * Straighten each line (rotate it level about its centre) and space the lines evenly, keeping
 * the first line where it is. Returns one transform per stroke key.
 */
export function straightenLines(boxes: readonly StrokeBox[], opts: TidyOptions = {}): Map<string, Affine> {
  const lines = groupLines(boxes)
  const out = new Map<string, Affine>()
  if (!lines.length) return out
  const pitch = linePitch(lines, opts)
  const firstY = (lines[0]!.minY + lines[0]!.maxY) / 2
  lines.forEach((line, i) => {
    const mx = (line.minX + line.maxX) / 2
    const my = (line.minY + line.maxY) / 2
    const level = rotateAbout(-Math.atan(slope(line)), mx, my)
    const move = translate(0, lines.length > 1 ? firstY + i * pitch - my : 0)
    const t = composeAffine(move, level)
    for (const b of line.boxes) out.set(b.key, t)
  })
  return out
}

export type Word = { boxes: StrokeBox[]; minX: number; maxX: number; line: number }

/** Split each line into words: a gap wider than 0.45 × the median line height starts a new word. */
export function splitWords(lines: readonly Line[]): Word[] {
  const h = median(lines.map((l) => l.maxY - l.minY))
  const gapMin = 0.45 * h
  const words: Word[] = []
  lines.forEach((line, li) => {
    let cur: Word | null = null
    for (const box of line.boxes) {
      if (cur && box.bounds.minX - cur.maxX <= gapMin) {
        cur.boxes.push(box)
        cur.maxX = Math.max(cur.maxX, box.bounds.maxX)
      } else {
        cur = { boxes: [box], minX: box.bounds.minX, maxX: box.bounds.maxX, line: li }
        words.push(cur)
      }
    }
  })
  return words
}

/**
 * Rewrap a paragraph to `width` units: words flow left to right from the paragraph's left edge,
 * a new line starts when the next word would pass the width (a word wider than the width gets a
 * line of its own). Line pitch and word spacing are measured from the writing. Returns one
 * translation per stroke key.
 */
export function rewrapParagraph(boxes: readonly StrokeBox[], width: number, opts: TidyOptions = {}): Map<string, Affine> {
  const lines = groupLines(boxes)
  const out = new Map<string, Affine>()
  if (!lines.length) return out
  const words = splitWords(lines)
  const h = median(lines.map((l) => l.maxY - l.minY))
  const gaps: number[] = []
  for (let i = 1; i < words.length; i++) if (words[i]!.line === words[i - 1]!.line) gaps.push(words[i]!.minX - words[i - 1]!.maxX)
  const space = gaps.length ? median(gaps) : 0.6 * h
  const centres = lines.map((l) => (l.minY + l.maxY) / 2)
  const pitch = lines.length > 1 ? (opts.spacing ?? median(centres.slice(1).map((c, i) => c - centres[i]!))) : linePitch(lines, opts)
  const left = Math.min(...lines.map((l) => l.minX))
  const right = left + Math.max(1, width)
  let x = left
  let row = 0
  for (const word of words) {
    const w = word.maxX - word.minX
    if (x > left && x + w > right) {
      row++
      x = left
    }
    const dx = x - word.minX
    const dy = centres[0]! + row * pitch - centres[word.line]!
    for (const b of word.boxes) out.set(b.key, translate(Math.round(dx), Math.round(dy)))
    x += w + space
  }
  return out
}
