/**
 * The built-in sticker set (R1-7). A sticker item stores only its id (`items[key].sticker`) and
 * an optional colour token; the drawing lives here, so every renderer (canvas, PDF, later Skia)
 * draws the same vector paths. Paths are on a 24 × 24 grid, stroked 2 units wide with round caps
 * and joins in the sticker's design-token colour; `fill` stickers are also filled.
 *
 * The shapes are lucide icons (https://lucide.dev, ISC licence), copied as path data so the
 * client package needs no icon dependency. APPEND-ONLY: a shipped id keeps its drawing.
 * Unknown ids (from a newer build) draw as a plain round badge.
 */

export type Sticker = {
  id: string
  label: string
  /** Default colour: a design-token name that reads on both themes. */
  colour: string
  fill: boolean
  /** SVG path data on a 24 × 24 grid. */
  paths: readonly string[]
}

export const STICKER_GRID = 24
export const STICKER_STROKE = 2

export const STICKERS: readonly Sticker[] = [
  { id: "star", label: "Star", colour: "warn", fill: true, paths: ["M11.525 2.295a.53.53 0 0 1 .95 0l2.31 4.679a2.123 2.123 0 0 0 1.595 1.16l5.166.756a.53.53 0 0 1 .294.904l-3.736 3.638a2.123 2.123 0 0 0-.611 1.878l.882 5.14a.53.53 0 0 1-.771.56l-4.618-2.428a2.122 2.122 0 0 0-1.973 0L6.396 21.01a.53.53 0 0 1-.77-.56l.881-5.139a2.122 2.122 0 0 0-.611-1.879L2.16 9.795a.53.53 0 0 1 .294-.906l5.165-.755a2.122 2.122 0 0 0 1.597-1.16z"] },
  { id: "heart", label: "Heart", colour: "danger", fill: true, paths: ["M2 9.5a5.5 5.5 0 0 1 9.591-3.676.56.56 0 0 0 .818 0A5.49 5.49 0 0 1 22 9.5c0 2.29-1.5 4-3 5.5l-5.492 5.313a2 2 0 0 1-3 .019L5 15c-1.5-1.5-3-3.2-3-5.5"] },
  { id: "check", label: "Done", colour: "success", fill: false, paths: ["M2 12a10 10 0 1 0 20 0a10 10 0 1 0 -20 0","m16 9-5.5 5.5L8 12"] },
  { id: "flag", label: "Flag", colour: "brand-blue", fill: false, paths: ["M4 22V4a1 1 0 0 1 .4-.8A6 6 0 0 1 8 2c3 0 5 2 7.333 2q2 0 3.067-.8A1 1 0 0 1 20 4v10a1 1 0 0 1-.4.8A6 6 0 0 1 16 16c-3 0-5-2-8-2a6 6 0 0 0-4 1.528"] },
  { id: "idea", label: "Idea", colour: "warn", fill: false, paths: ["M15 14c.2-1 .7-1.7 1.5-2.5 1-.9 1.5-2.2 1.5-3.5A6 6 0 0 0 6 8c0 1 .2 2.2 1.5 3.5.7.7 1.3 1.5 1.5 2.5","M9 18h6","M10 22h4"] },
  { id: "important", label: "Important", colour: "danger", fill: false, paths: ["m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3","M12 9v4","M12 17h.01"] },
  { id: "question", label: "Question", colour: "brand-blue", fill: false, paths: ["M2 12a10 10 0 1 0 20 0a10 10 0 1 0 -20 0","M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3","M12 17h.01"] },
  { id: "smile", label: "Smile", colour: "warn", fill: false, paths: ["M15 10V9","M16.472 15a6 6 0 01-8.943 0","M9 10V9","M2 12a10 10 0 1 0 20 0a10 10 0 1 0 -20 0"] },
  { id: "thumbs-up", label: "Thumbs up", colour: "brand-blue", fill: false, paths: ["M15 5.88 14 10h5.83a2 2 0 0 1 1.92 2.56l-2.33 8A2 2 0 0 1 17.5 22H4a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2h2.76a2 2 0 0 0 1.79-1.11L12 2a3.13 3.13 0 0 1 3 3.88Z","M7 10v12"] },
  { id: "pin", label: "Pin", colour: "danger", fill: false, paths: ["M20 10c0 4.993-5.539 10.193-7.399 11.799a1 1 0 0 1-1.202 0C9.539 20.193 4 14.993 4 10a8 8 0 0 1 16 0","M9 10a3 3 0 1 0 6 0a3 3 0 1 0 -6 0"] },
  { id: "calendar", label: "Calendar", colour: "brand-blue", fill: false, paths: ["M8 2v3","M16 2v3","M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1 -2 2h-14a2 2 0 0 1 -2 -2v-14a2 2 0 0 1 2 -2Z","M3 9h18"] },
  { id: "clock", label: "Clock", colour: "ink-muted", fill: false, paths: ["M2 12a10 10 0 1 0 20 0a10 10 0 1 0 -20 0","M12 6v6l4 2"] },
  { id: "sun", label: "Sun", colour: "warn", fill: false, paths: ["M8 12a4 4 0 1 0 8 0a4 4 0 1 0 -8 0","M12 2v2","M12 20v2","m4.93 4.93 1.41 1.41","m17.66 17.66 1.41 1.41","M2 12h2","M20 12h2","m6.34 17.66-1.41 1.41","m19.07 4.93-1.41 1.41"] },
  { id: "moon", label: "Moon", colour: "ink", fill: false, paths: ["M20.985 12.486a9 9 0 1 1-9.473-9.472c.405-.022.617.46.402.803a6 6 0 0 0 8.268 8.268c.344-.215.825-.004.803.401"] },
  { id: "coffee", label: "Coffee", colour: "ink-secondary", fill: false, paths: ["M10 2v2","M14 2v2","M16 8a1 1 0 0 1 1 1v8a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4V9a1 1 0 0 1 1-1h14a4 4 0 1 1 0 8h-1","M6 2v2"] },
  { id: "trophy", label: "Trophy", colour: "warn", fill: false, paths: ["M10 14.66V17a1 1 0 0 1-1 1 2 2 0 0 0-2 2v2","M14 14.66V17a1 1 0 0 0 1 1 2 2 0 0 1 2 2v2","M17.916 10H19.5A2.5 2.5 0 0 0 22 7.5V5a1 1 0 0 0-1-1h-3","M4 22h16","M6 9a6 6 0 0 0 12 0V3a1 1 0 0 0-1-1H7a1 1 0 0 0-1 1z","M6.084 10H4.5A2.5 2.5 0 0 1 2 7.5V5a1 1 0 0 1 1-1h3"] },
  { id: "zap", label: "Lightning", colour: "warn", fill: true, paths: ["M15.914 4a1.5 1.5 0 00-2.474-1.561l-9 9A1.5 1.5 0 005.5 14h4.002a.5.5 0 01.471.666L8.086 20a1.5 1.5 0 002.475 1.56l9-9A1.5 1.5 0 0018.5 10h-3.997a.5.5 0 01-.472-.667z"] },
  { id: "target", label: "Target", colour: "danger", fill: false, paths: ["M2 12a10 10 0 1 0 20 0a10 10 0 1 0 -20 0","M6 12a6 6 0 1 0 12 0a6 6 0 1 0 -12 0","M10 12a2 2 0 1 0 4 0a2 2 0 1 0 -4 0"] },
  { id: "rocket", label: "Rocket", colour: "brand-blue", fill: false, paths: ["M12 15v5s3.03-.55 4-2c1.08-1.62 0-5 0-5","M4.5 16.5c-1.5 1.26-2 5-2 5s3.74-.5 5-2c.71-.84.7-2.13-.09-2.91a2.18 2.18 0 0 0-2.91-.09","M9 12a22 22 0 0 1 2-3.95A12.88 12.88 0 0 1 22 2c0 2.72-.78 7.5-6 11a22.4 22.4 0 0 1-4 2z","M9 12H4s.55-3.03 2-4c1.62-1.08 5 .05 5 .05"] },
  { id: "book", label: "Book", colour: "ink", fill: false, paths: ["M12 5v16","M20.001 19A2 2 0 0022 17V5a2 2 0 00-1.999-2L16 3.002A5 5 0 0012 5a5 5 0 00-4-2H4a2 2 0 00-2 2v12a2 2 0 001.999 2H8a5 5 0 014 2 5 5 0 014-2z"] },
  { id: "music", label: "Music", colour: "brand-blue", fill: false, paths: ["M21 16V3a1 1 0 0 0-1.28-.96l-10 2.917a1 1 0 0 0-.72.96V19","M15 16a3 3 0 1 0 6 0a3 3 0 1 0 -6 0","M3 19a3 3 0 1 0 6 0a3 3 0 1 0 -6 0"] },
  { id: "sparkles", label: "Sparkles", colour: "success", fill: false, paths: ["M11.017 2.814a1 1 0 0 1 1.966 0l1.051 5.558a2 2 0 0 0 1.594 1.594l5.558 1.051a1 1 0 0 1 0 1.966l-5.558 1.051a2 2 0 0 0-1.594 1.594l-1.051 5.558a1 1 0 0 1-1.966 0l-1.051-5.558a2 2 0 0 0-1.594-1.594l-5.558-1.051a1 1 0 0 1 0-1.966l5.558-1.051a2 2 0 0 0 1.594-1.594z","M20 2v4","M22 4h-4","M2 20a2 2 0 1 0 4 0a2 2 0 1 0 -4 0"] },

]

/** Drawn for a sticker id this build does not know. */
export const UNKNOWN_STICKER: Sticker = { id: "unknown", label: "Sticker", colour: "ink-muted", fill: false, paths: ["M2 12a10 10 0 1 0 20 0a10 10 0 1 0 -20 0"] }

const BY_ID = new Map(STICKERS.map((s) => [s.id, s]))

export function stickerFor(id: string | null | undefined): Sticker {
  return (id && BY_ID.get(id)) || UNKNOWN_STICKER
}

/** Colours a sticker can take (design tokens that read on light and dark paper). */
export const STICKER_COLOURS: readonly { token: string; label: string }[] = [
  { token: "ink", label: "Ink" },
  { token: "brand-blue", label: "Blue" },
  { token: "warn", label: "Orange" },
  { token: "success", label: "Green" },
  { token: "danger", label: "Red" },
]
