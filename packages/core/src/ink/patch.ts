import { err, ok, type Result } from "../result"
import { ByteReader, ByteWriter } from "./bytes"
import { MAX_COORD, MAX_STROKE_BYTES, MAX_STROKE_POINTS } from "./stroke"

/**
 * PatchV1: a move/resize/recolour of one stroke, kept apart from the immutable stroke blob
 * (last write wins per stroke). `u8 version, u8 flags, f32×6 affine, [varint colour], [u16 width scale]`.
 * The affine [a, b, c, d, e, f] maps (x, y) to (a·x + c·y + e, b·x + d·y + f), in units.
 */
export const PATCH_VERSION = 1
const P_COLOUR = 1
const P_WIDTH = 2
const P_KNOWN = P_COLOUR | P_WIDTH

export type Affine = readonly [number, number, number, number, number, number]
export const IDENTITY: Affine = [1, 0, 0, 1, 0, 0]

export type PatchV1 = {
  affine: Affine
  /** Palette index overriding the stroke's colour. */
  colour?: number | null
  /** Width multiplier, stored in 1/1000 steps (0 to 65.535). */
  widthScale?: number | null
}

export function encodePatch(p: PatchV1): Result<Uint8Array, "invalid"> {
  if (p.affine.length !== 6 || !p.affine.every((v) => Number.isFinite(v) && Math.abs(v) <= 3.4e38)) return err("invalid", "Invalid transform")
  const hasColour = p.colour !== undefined && p.colour !== null
  const hasWidth = p.widthScale !== undefined && p.widthScale !== null
  if (hasColour && !(Number.isSafeInteger(p.colour) && (p.colour as number) >= 0)) return err("invalid", "Invalid colour")
  const scale = hasWidth ? Math.round((p.widthScale as number) * 1000) : 0
  if (hasWidth && !(Number.isFinite(scale) && scale >= 0 && scale <= 0xffff)) return err("invalid", "Invalid width scale")
  const w = new ByteWriter()
  w.u8(PATCH_VERSION)
  w.u8((hasColour ? P_COLOUR : 0) | (hasWidth ? P_WIDTH : 0))
  for (const v of p.affine) w.f32(v)
  if (hasColour) w.varint(p.colour as number)
  if (hasWidth) w.u16(scale)
  return ok(w.bytes())
}

/** Never throws; null for anything that is not a valid PatchV1. */
export function decodePatch(bytes: unknown): PatchV1 | null {
  try {
    if (!(bytes instanceof Uint8Array) || bytes.length > 64) return null
    const r = new ByteReader(bytes)
    if (r.u8() !== PATCH_VERSION) return null
    const flags = r.u8()
    if ((flags & ~P_KNOWN) !== 0) return null
    const affine = [r.f32(), r.f32(), r.f32(), r.f32(), r.f32(), r.f32()] as const
    const patch: PatchV1 = { affine }
    if (flags & P_COLOUR) patch.colour = r.varint()
    if (flags & P_WIDTH) patch.widthScale = r.u16() / 1000
    if (r.failed || !r.done || !affine.every(Number.isFinite)) return null
    return patch
  } catch {
    return null
  }
}

/** `outer ∘ inner`: apply `inner` first, then `outer`. */
export function composeAffine(outer: Affine, inner: Affine): Affine {
  const [a1, b1, c1, d1, e1, f1] = outer
  const [a2, b2, c2, d2, e2, f2] = inner
  return [a1 * a2 + c1 * b2, b1 * a2 + d1 * b2, a1 * c2 + c1 * d2, b1 * c2 + d1 * d2, a1 * e2 + c1 * f2 + e1, b1 * e2 + d1 * f2 + f1]
}

/**
 * CutV1: one partial erase of a stroke, an eraser capsule path in the stroke's own (unpatched)
 * coordinates. `u8 version, varint radius, varint n, zigzag-delta points`. Rendering subtracts
 * every cut of a stroke from its outline, so concurrent partial erases compose (union of cuts).
 */
export const CUT_VERSION = 1
export type CutV1 = { radius: number; points: { x: number; y: number }[] }

export function encodeCut(c: CutV1): Result<Uint8Array, "invalid" | "too_large"> {
  const radius = Math.round(c.radius)
  const n = c.points.length
  if (!Number.isSafeInteger(radius) || radius < 0 || n < 1 || n > MAX_STROKE_POINTS) return err("invalid", "Invalid cut")
  const w = new ByteWriter()
  w.u8(CUT_VERSION)
  w.varint(radius)
  w.varint(n)
  let px = 0
  let py = 0
  for (const p of c.points) {
    const x = Math.round(p.x)
    const y = Math.round(p.y)
    if (!Number.isFinite(x) || !Number.isFinite(y) || Math.abs(x) > MAX_COORD || Math.abs(y) > MAX_COORD) return err("invalid", "Point out of range")
    w.zigzag(x - px)
    w.zigzag(y - py)
    px = x
    py = y
  }
  const out = w.bytes()
  if (out.length > MAX_STROKE_BYTES) return err("too_large", "Cut is too large")
  return ok(out)
}

/** Never throws; null for anything that is not a valid CutV1. */
export function decodeCut(bytes: unknown): CutV1 | null {
  try {
    if (!(bytes instanceof Uint8Array) || bytes.length < 1 || bytes.length > MAX_STROKE_BYTES) return null
    const r = new ByteReader(bytes)
    if (r.u8() !== CUT_VERSION) return null
    const radius = r.varint()
    const n = r.varint()
    if (r.failed || n < 1 || n > MAX_STROKE_POINTS) return null
    const points: { x: number; y: number }[] = []
    let x = 0
    let y = 0
    for (let i = 0; i < n; i++) {
      x += r.zigzag()
      y += r.zigzag()
      if (r.failed || Math.abs(x) > MAX_COORD || Math.abs(y) > MAX_COORD) return null
      points.push({ x, y })
    }
    if (!r.done) return null
    return { radius, points }
  } catch {
    return null
  }
}
