import type { InkColourToken } from "@personal/core"

/**
 * Which design token (docs/design/tokens.json) draws each ink palette entry. Ink is stored as an
 * INK_PALETTE index; the colour itself always comes from the tokens, so dark mode works by the
 * token swap and no hex is ever stored or hard-coded. Entries the UI does not offer yet (purple,
 * teal, yellow) map to the nearest token so ink from a newer build still shows.
 */
export const INK_DESIGN_TOKEN: Record<InkColourToken, string> = {
  ink: "ink",
  "ink-blue": "brand-blue",
  "ink-red": "danger",
  "ink-green": "success",
  "ink-orange": "warn",
  "ink-purple": "brand-navy",
  "ink-teal": "success",
  "ink-grey": "ink-muted",
  "highlight-yellow": "warn",
  "highlight-green": "success",
  "highlight-pink": "danger",
  "highlight-blue": "brand-blue",
  "highlight-orange": "warn",
}

/** Built-in notebook covers (R1-3): `notes.cover` holds the id; each draws with design tokens (fill and text). */
export const COVERS: readonly { id: string; label: string; token: string; text: string }[] = [
  { id: "cover-navy", label: "Navy", token: "brand-navy", text: "ink-on-brand" },
  { id: "cover-blue", label: "Blue", token: "brand-blue", text: "ink-on-brand" },
  { id: "cover-lavender", label: "Lavender", token: "brand-lavender", text: "brand-navy" },
  { id: "cover-lilac", label: "Lilac", token: "note-lilac", text: "ink" },
  { id: "cover-sand", label: "Sand", token: "note-sand", text: "ink" },
  { id: "cover-mint", label: "Mint", token: "note-mint", text: "ink" },
]

export function coverFor(id: string | null | undefined) {
  return COVERS.find((c) => c.id === id) ?? COVERS[0]!
}
