import { UNITS_PER_PT } from "@personal/core"
import type { NewItem } from "./page-doc"
import { stickerFor } from "./stickers"

/**
 * Sticky notes, text boxes and stickers (R1-7, R1-8): their colours and default sizes. Items are
 * stored in the page doc's `items` map (page-doc.ts); colours are design-token names.
 *
 * New items go on the "under" layer: between the paper and the ink, so you can write on a sticky
 * note with the pen and the ink stays visible.
 */

type XY = { x: number; y: number }

/** Sticky note paper colours (tokens; dark mode swaps them). */
export const STICKY_COLOURS: readonly { token: string; label: string }[] = [
  { token: "note-sand", label: "Yellow" },
  { token: "note-mint", label: "Green" },
  { token: "note-lilac", label: "Lilac" },
  { token: "warn-tint", label: "Orange" },
  { token: "danger-tint", label: "Pink" },
]

/** Text box colours (tokens). */
export const TEXT_COLOURS: readonly { token: string; label: string }[] = [
  { token: "ink", label: "Ink" },
  { token: "brand-blue", label: "Blue" },
  { token: "warn", label: "Orange" },
  { token: "success", label: "Green" },
  { token: "danger", label: "Red" },
]

/** Coloured page tabs (R1-7): `note_pages.tab_colour` holds one of these design tokens, shown in the page strip. */
export const TAB_COLOURS: readonly { token: string; label: string }[] = [
  { token: "brand-blue", label: "Blue" },
  { token: "warn", label: "Orange" },
  { token: "success", label: "Green" },
  { token: "danger", label: "Red" },
  { token: "brand-lavender", label: "Lavender" },
  { token: "ink-muted", label: "Grey" },
]

export function tabLabel(token: string | null | undefined): string | null {
  return TAB_COLOURS.find((t) => t.token === token)?.label ?? (token ? "Coloured" : null)
}

export const STICKY_SIZE_PT = 150
export const STICKY_FONT_PT = 16
export const TEXT_BOX_SIZE_PT = { w: 240, h: 40 }
export const TEXT_FONT_PT = 16
export const STICKER_SIZE_PT = 48
/** Inner padding of a sticky note, in points. */
export const STICKY_PADDING_PT = 12
/** Line height as a multiple of the font size. */
export const ITEM_LINE_HEIGHT = 1.35

const u = (pt: number) => Math.round(pt * UNITS_PER_PT)

/** A sticky note centred on `at` (units). */
export function newSticky(at: XY, z: string, colour: string = STICKY_COLOURS[0]!.token, text = ""): NewItem {
  const s = u(STICKY_SIZE_PT)
  return { t: "sticky", x: Math.round(at.x - s / 2), y: Math.round(at.y - s / 2), w: s, h: s, z, layer: "under", colour, text, font_pt: STICKY_FONT_PT }
}

/** A text box whose first line starts at `at` (units). */
export function newTextBox(at: XY, z: string, colour = "ink", text = "", fontPt = TEXT_FONT_PT, widthPt = TEXT_BOX_SIZE_PT.w): NewItem {
  return { t: "text", x: Math.round(at.x), y: Math.round(at.y - u(fontPt * 0.8)), w: u(widthPt), h: u(Math.max(TEXT_BOX_SIZE_PT.h, fontPt * ITEM_LINE_HEIGHT + 8)), z, layer: "under", colour, text, font_pt: fontPt }
}

/** A sticker centred on `at` (units). */
export function newSticker(at: XY, z: string, stickerId: string, colour?: string): NewItem {
  const s = u(STICKER_SIZE_PT)
  return { t: "sticker", x: Math.round(at.x - s / 2), y: Math.round(at.y - s / 2), w: s, h: s, z, layer: "under", sticker: stickerId, colour: colour ?? stickerFor(stickerId).colour }
}

/**
 * Break text into lines that fit `maxWidth`, measuring with `measure` (canvas measureText on the
 * web, pdf-lib font widths in PDF). Words longer than a line are broken by character. Explicit
 * line breaks are kept.
 */
export function wrapText(text: string, maxWidth: number, measure: (s: string) => number): string[] {
  const out: string[] = []
  for (const para of text.split("\n")) {
    const words = para.split(/(\s+)/).filter((w) => w.length > 0)
    let line = ""
    for (const word of words) {
      const next = line + word
      if (!line || measure(next.trimEnd()) <= maxWidth) {
        line = next
        continue
      }
      out.push(line.trimEnd())
      line = word.trimStart()
      // A single word wider than the box: break it.
      while (line && measure(line) > maxWidth && line.length > 1) {
        let cut = line.length - 1
        while (cut > 1 && measure(line.slice(0, cut)) > maxWidth) cut--
        out.push(line.slice(0, cut))
        line = line.slice(cut)
      }
    }
    // A leading long word on a fresh line.
    while (line && measure(line) > maxWidth && line.length > 1 && !/\s/.test(line)) {
      let cut = line.length - 1
      while (cut > 1 && measure(line.slice(0, cut)) > maxWidth) cut--
      out.push(line.slice(0, cut))
      line = line.slice(cut)
    }
    out.push(line.trimEnd())
  }
  return out
}
