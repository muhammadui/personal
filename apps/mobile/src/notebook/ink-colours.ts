import { INK_DESIGN_TOKEN, type StrokeLook } from "@personal/client"
import type { Palette } from "../theme/tokens"
import { tokenColour } from "../theme/token-colour"

/**
 * Colours for ink, paper, notes and covers on the phone canvas: always design tokens from the
 * current palette (so dark mode is the token swap), exactly as the web reads its CSS variables.
 */

/** A design token name ("brand-blue") to its colour in this palette; unknown tokens fall back to ink. */
export function tokenReader(palette: Palette): (name: string) => string {
  return (name) => {
    const key = name.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase())
    return key in palette ? tokenColour(palette, name) : palette.ink
  }
}

/** The fill colour of one stroke. Custom RGBA (from a future build) is used as stored. */
export function inkFill(look: StrokeLook, token: (name: string) => string): string {
  if (look.rgba) return `rgba(${look.rgba[0]},${look.rgba[1]},${look.rgba[2]},${(look.rgba[3] / 255).toFixed(3)})`
  return token(INK_DESIGN_TOKEN[look.colour] ?? "ink")
}
