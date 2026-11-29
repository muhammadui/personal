import { INK_DESIGN_TOKEN, type StrokeLook } from "@personal/client"
import tokens from "../../../../../docs/design/tokens.json"

/**
 * Colours for ink, paper and covers, always from the design tokens (docs/design/tokens.json):
 * on screen through the CSS variables (so dark mode is the token swap), in PDF export from the
 * tokens' light values (paper is white).
 */

type TokenFile = { color: { tokens: { name: string; value: { light: string; dark: string } }[] } }
const LIGHT = new Map((tokens as TokenFile).color.tokens.map((t) => [t.name, t.value.light]))

/** A token's light-theme value (PDF export). */
export function lightToken(name: string): string {
  return LIGHT.get(name) ?? LIGHT.get("ink")!
}

/** Reads CSS variables once per render pass; cheap enough to make per frame. */
export function tokenReader(el: Element = document.documentElement): (name: string) => string {
  const style = getComputedStyle(el)
  const memo = new Map<string, string>()
  return (name) => {
    let v = memo.get(name)
    if (v === undefined) {
      v = style.getPropertyValue(`--${name}`).trim() || lightToken(name)
      memo.set(name, v)
    }
    return v
  }
}

export function isDarkTheme(): boolean {
  return document.documentElement.dataset.theme === "dark"
}

/** The fill colour of one stroke. Custom RGBA (from a future build) is used as stored. */
export function inkFill(look: StrokeLook, token: (name: string) => string): string {
  if (look.rgba) return `rgba(${look.rgba[0]},${look.rgba[1]},${look.rgba[2]},${(look.rgba[3] / 255).toFixed(3)})`
  return token(INK_DESIGN_TOKEN[look.colour] ?? "ink")
}

/** "#RRGGBB" → 0..1 channels, for pdf-lib. */
export function hexChannels(hex: string): [number, number, number] {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/i.exec(hex.trim())
  if (!m) return [0, 0, 0]
  return [parseInt(m[1]!, 16) / 255, parseInt(m[2]!, 16) / 255, parseInt(m[3]!, 16) / 255]
}
