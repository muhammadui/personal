/**
 * Ink colours are stored as an index into this table of design-token names, never as hex
 * (docs/design/tokens.json). APPEND-ONLY: an index, once shipped, keeps its meaning for ever,
 * because old strokes store the index. Custom colours use the stroke's RGBA flag instead.
 */
export const INK_PALETTE = [
  "ink", // 0: default pen colour (follows light/dark theme)
  "ink-blue",
  "ink-red",
  "ink-green",
  "ink-orange",
  "ink-purple",
  "ink-teal",
  "ink-grey",
  "highlight-yellow",
  "highlight-green",
  "highlight-pink",
  "highlight-blue",
  "highlight-orange",
] as const

export type InkColourToken = (typeof INK_PALETTE)[number]

/** Palette index for a token name, or -1. */
export function inkColourIndex(token: string): number {
  return (INK_PALETTE as readonly string[]).indexOf(token)
}

/** Token name for a stored index; unknown (future) indexes fall back to the default ink. */
export function inkColourToken(index: number): InkColourToken {
  return INK_PALETTE[index] ?? "ink"
}

/**
 * Outline options per stroke `render_version` and tool, passed to perfect-freehand (pinned
 * version) on every platform. A shipped version is FROZEN: tuning means adding version 2, so old
 * ink never reshapes. Keys are tool names from `STROKE_TOOLS`.
 */
export type OutlineOptions = {
  thinning: number
  smoothing: number
  streamline: number
  simulatePressure: boolean
  /** Rendered with multiply blending (highlighter). */
  multiply: boolean
}

export const INK_RENDER_OPTIONS: Readonly<Record<number, Readonly<Record<"pen" | "pencil" | "highlighter" | "marker", OutlineOptions>>>> = {
  1: {
    pen: { thinning: 0.6, smoothing: 0.5, streamline: 0.5, simulatePressure: false, multiply: false },
    pencil: { thinning: 0.3, smoothing: 0.4, streamline: 0.4, simulatePressure: false, multiply: false },
    highlighter: { thinning: 0, smoothing: 0.6, streamline: 0.6, simulatePressure: false, multiply: true },
    marker: { thinning: 0.1, smoothing: 0.5, streamline: 0.5, simulatePressure: false, multiply: false },
  },
}

export const CURRENT_RENDER_VERSION = 1
