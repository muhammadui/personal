import { z } from "zod"
import { MAX_COORD } from "./stroke"

/**
 * Items on a notebook page or whiteboard (docs/plans/notebooks-data-model.md section 4): each is
 * a nested Y.Map in the page doc's `items` map, keyed by a UUIDv7. Every field is its own map
 * entry, so two devices that move and recolour one sticky note offline both keep their change;
 * typing merges letter by letter (Y.Text); deleting the item wins over a concurrent edit.
 *
 * Positions and sizes are in units (1/20 pt). `z` is a rank (packages/core/src/rank.ts) that
 * orders items within their layer; "under" items sit between the paper and the ink, "over"
 * items above the ink.
 *
 * Decoding is TOLERANT: an item of a kind this build does not know, or with a field it cannot
 * read, is left out (never an error), so an older app keeps working when a newer one adds kinds.
 * Extra fields a newer build adds are ignored.
 */

export const ITEM_KINDS = ["text", "image", "sticker", "sticky"] as const
export type ItemKind = (typeof ITEM_KINDS)[number]
export type ItemLayer = "under" | "over"

/** The largest item side: 14,400 pt (the largest page side), in units. */
export const MAX_ITEM_SIZE = 14_400 * 20
/** Text in one text box or sticky note. */
export const MAX_ITEM_TEXT = 10_000

const coord = z.number().finite().min(-MAX_COORD).max(MAX_COORD)
const side = z.number().finite().positive().max(MAX_ITEM_SIZE)
/** A design-token name (docs/design/tokens.json), never a hex value. */
const token = z.string().regex(/^[a-z][a-z0-9-]{0,31}$/)

const base = {
  x: coord,
  y: coord,
  w: side,
  h: side,
  /** Radians, clockwise. */
  rot: z.number().finite().min(-100).max(100),
  layer: z.enum(["under", "over"]),
  z: z.string().max(64),
}

export const textItemSchema = z.object({
  ...base,
  t: z.literal("text"),
  text: z.string().max(MAX_ITEM_TEXT),
  font_pt: z.number().min(4).max(400).nullish(),
  colour: token.nullish(),
})

export const stickyItemSchema = z.object({
  ...base,
  t: z.literal("sticky"),
  text: z.string().max(MAX_ITEM_TEXT),
  font_pt: z.number().min(4).max(400).nullish(),
  /** The note's paper colour. */
  colour: token,
})

export const stickerItemSchema = z.object({
  ...base,
  t: z.literal("sticker"),
  /** A built-in sticker id (packages/client/src/notebook/stickers.ts). Unknown ids draw as a plain badge. */
  sticker: z.string().regex(/^[a-z0-9-]{1,32}$/),
  colour: token.nullish(),
})

export const imageItemSchema = z.object({
  ...base,
  t: z.literal("image"),
  att: z.uuid(),
})

export const pageItemSchema = z.discriminatedUnion("t", [textItemSchema, stickyItemSchema, stickerItemSchema, imageItemSchema])
export type PageItem = z.infer<typeof pageItemSchema>

/**
 * Read one item from its plain fields (the Y.Map's entries, with Y.Text as a string). Returns
 * null for unknown kinds and unreadable items, which every renderer then skips. Missing `rot`
 * and `layer` take their defaults (0, "over"), as written by the first notebook build.
 */
export function parseItem(raw: unknown): PageItem | null {
  if (!raw || typeof raw !== "object") return null
  const r = raw as Record<string, unknown>
  if (!(ITEM_KINDS as readonly unknown[]).includes(r.t)) return null
  const withDefaults = { ...r, rot: r.rot ?? 0, layer: r.layer ?? "over", z: r.z ?? "" }
  const parsed = pageItemSchema.safeParse(withDefaults)
  return parsed.success ? parsed.data : null
}
