/** Colour choices for lists and folders: names of design tokens, stored in `lists.colour` / `folders.colour`. */
export const LIST_COLOURS: { value: string; label: string }[] = [
  { value: "brand-blue", label: "Blue" },
  { value: "brand-navy", label: "Navy" },
  { value: "warn", label: "Amber" },
  { value: "brand-lavender", label: "Lavender" },
  { value: "success", label: "Green" },
  { value: "ink-muted", label: "Grey" },
]

const KNOWN = new Set(LIST_COLOURS.map((c) => c.value))

/** The token name to paint a list or folder with: its own colour, or grey for the Inbox and blue otherwise. */
export function listColourToken(colour: string | null | undefined, isInbox = false): string {
  if (colour && KNOWN.has(colour)) return colour
  return isInbox ? "ink-muted" : "brand-blue"
}
