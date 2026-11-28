import type { ColorName, Palette } from "./tokens"

/** "brand-blue" (a token name as stored in `lists.colour`) to its colour in the current palette. */
export function tokenColour(palette: Palette, token: string): string {
  const key = token.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase()) as ColorName
  return palette[key] ?? palette.brandBlue
}
