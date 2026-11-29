import { err, ok, type Result } from "../result"
import { ByteReader, ByteWriter } from "./bytes"

/**
 * StrokeV1: one ink stroke as an immutable binary blob (docs/plans/notebooks-data-model.md
 * section 5). Units are 1/20 pt. Input points are stored, not outlines; every platform computes
 * the same outline from them.
 *
 *   u8 version=1, u8 tool, u8 flags, varint colour, [4 rgba], varint width, u8 opacity,
 *   u8 render_version, varint t0, varint duration_ms, varint n,
 *   point0: zz x, zz y, [u8 p];  point i: zz dx, zz dy, [zz dp], [varint dt]
 */

export const STROKE_VERSION = 1
/** A stroke blob never exceeds this; the decoder refuses anything larger. */
export const MAX_STROKE_BYTES = 65_536
export const MAX_STROKE_POINTS = 10_000
/** Coordinates beyond ±2^31 units (about 107 million pt) are refused. */
export const MAX_COORD = 2 ** 31
/** Stroke times (`t0`) count milliseconds from this instant. */
export const INK_EPOCH_MS = Date.UTC(2024, 0, 1)
/** Units per PDF point. */
export const UNITS_PER_PT = 20

export const STROKE_TOOLS = {
  pen: 0,
  pencil: 1,
  highlighter: 2,
  marker: 3, // reserved
  line: 16,
  polyline: 17,
  rect: 18,
  ellipse: 19,
  arrow: 20,
} as const
export type StrokeTool = keyof typeof STROKE_TOOLS
const TOOL_BY_CODE = new Map<number, StrokeTool>(Object.entries(STROKE_TOOLS).map(([k, v]) => [v, k as StrokeTool]))

const FLAG_PRESSURE = 1
const FLAG_TIME = 2
const FLAG_TILT = 4 // reserved: no layout defined yet, so a stroke with it set is refused
const FLAG_RGBA = 8
const FLAG_CLOSED = 16
const KNOWN_FLAGS = FLAG_PRESSURE | FLAG_TIME | FLAG_RGBA | FLAG_CLOSED

/** x, y in units; p pressure 0..1 (when the stroke has pressure); t ms since the stroke started. */
export type StrokePoint = { x: number; y: number; p?: number; t?: number }

export type StrokeV1 = {
  tool: StrokeTool
  /** Index into INK_PALETTE. */
  colour: number
  /** Custom colour, each 0..255, used instead of the palette when set. */
  rgba?: readonly [number, number, number, number] | null
  /** Units. */
  width: number
  /** 0..255. */
  opacity: number
  renderVersion: number
  /** ms since INK_EPOCH_MS on the drawing device's clock (audio sync only, never conflicts). */
  t0: number
  durationMs: number
  closed?: boolean
  pressure: boolean
  time: boolean
  points: StrokePoint[]
}

export type StrokeEncodeError = "invalid" | "too_large"

const isNonNegInt = (v: number, max = Number.MAX_SAFE_INTEGER) => Number.isSafeInteger(v) && v >= 0 && v <= max
const quantPressure = (p: number | undefined) => Math.max(0, Math.min(255, Math.round((Number.isFinite(p) ? (p as number) : 0.5) * 255)))

/** Encode a stroke. Coordinates are rounded to whole units, pressure to 1/255, times to ms. */
export function encodeStroke(s: StrokeV1): Result<Uint8Array, StrokeEncodeError> {
  const code = STROKE_TOOLS[s.tool]
  if (code === undefined) return err("invalid", "Unknown tool")
  const n = s.points.length
  if (n < 1 || n > MAX_STROKE_POINTS) return err("invalid", `A stroke has 1 to ${MAX_STROKE_POINTS} points`)
  const width = Math.round(s.width)
  const t0 = Math.round(s.t0)
  const duration = Math.round(s.durationMs)
  if (!isNonNegInt(s.colour) || !isNonNegInt(width) || !isNonNegInt(s.opacity, 255) || !isNonNegInt(s.renderVersion, 255)) {
    return err("invalid", "Invalid stroke style")
  }
  if (!isNonNegInt(t0) || !isNonNegInt(duration)) return err("invalid", "Invalid stroke time")
  if (s.rgba && !s.rgba.every((c) => isNonNegInt(c, 255))) return err("invalid", "Invalid colour")
  const flags = (s.pressure ? FLAG_PRESSURE : 0) | (s.time ? FLAG_TIME : 0) | (s.rgba ? FLAG_RGBA : 0) | (s.closed ? FLAG_CLOSED : 0)

  const w = new ByteWriter()
  w.u8(STROKE_VERSION)
  w.u8(code)
  w.u8(flags)
  w.varint(s.colour)
  if (s.rgba) for (const c of s.rgba) w.u8(c)
  w.varint(width)
  w.u8(s.opacity)
  w.u8(s.renderVersion)
  w.varint(t0)
  w.varint(duration)
  w.varint(n)
  let px = 0
  let py = 0
  let pp = 0
  let pt = 0
  for (let i = 0; i < n; i++) {
    const pt_ = s.points[i] as StrokePoint
    const x = Math.round(pt_.x)
    const y = Math.round(pt_.y)
    if (!Number.isFinite(x) || !Number.isFinite(y) || Math.abs(x) > MAX_COORD || Math.abs(y) > MAX_COORD) return err("invalid", "Point out of range")
    const p = quantPressure(pt_.p)
    if (i === 0) {
      w.zigzag(x)
      w.zigzag(y)
      if (s.pressure) w.u8(p)
    } else {
      w.zigzag(x - px)
      w.zigzag(y - py)
      if (s.pressure) w.zigzag(p - pp)
      if (s.time) {
        const t = Math.max(pt, Math.round(Number.isFinite(pt_.t) ? (pt_.t as number) : pt))
        w.varint(t - pt)
        pt = t
      }
    }
    px = x
    py = y
    pp = p
  }
  const out = w.bytes()
  if (out.length > MAX_STROKE_BYTES) return err("too_large", "Stroke is too large")
  return ok(out)
}

/**
 * Decode a stroke blob. NEVER throws: malformed, truncated, oversized or unknown input returns
 * null, and the renderer skips it.
 */
export function decodeStroke(bytes: unknown): StrokeV1 | null {
  try {
    if (!(bytes instanceof Uint8Array) || bytes.length < 1 || bytes.length > MAX_STROKE_BYTES) return null
    const r = new ByteReader(bytes)
    if (r.u8() !== STROKE_VERSION) return null
    const tool = TOOL_BY_CODE.get(r.u8())
    const flags = r.u8()
    if (!tool || (flags & ~KNOWN_FLAGS) !== 0 || (flags & FLAG_TILT) !== 0) return null
    const colour = r.varint()
    let rgba: [number, number, number, number] | null = null
    if (flags & FLAG_RGBA) rgba = [r.u8(), r.u8(), r.u8(), r.u8()]
    const width = r.varint()
    const opacity = r.u8()
    const renderVersion = r.u8()
    const t0 = r.varint()
    const durationMs = r.varint()
    const n = r.varint()
    if (r.failed || n < 1 || n > MAX_STROKE_POINTS) return null
    const pressure = (flags & FLAG_PRESSURE) !== 0
    const time = (flags & FLAG_TIME) !== 0
    const points: StrokePoint[] = []
    let x = 0
    let y = 0
    let p = 0
    let t = 0
    for (let i = 0; i < n; i++) {
      if (i === 0) {
        x = r.zigzag()
        y = r.zigzag()
        if (pressure) p = r.u8()
      } else {
        x += r.zigzag()
        y += r.zigzag()
        if (pressure) p += r.zigzag()
        if (time) t += r.varint()
      }
      if (r.failed || Math.abs(x) > MAX_COORD || Math.abs(y) > MAX_COORD || p < 0 || p > 255 || !Number.isSafeInteger(t)) return null
      const point: StrokePoint = { x, y }
      if (pressure) point.p = p / 255
      if (time) point.t = t
      points.push(point)
    }
    if (!r.done) return null // trailing bytes: not a v1 stroke
    return { tool, colour, rgba, width, opacity, renderVersion, t0, durationMs, closed: (flags & FLAG_CLOSED) !== 0, pressure, time, points }
  } catch {
    return null
  }
}

/**
 * Thin raw input points at capture: keep a point if it is at least `minDistance` units (default
 * 0.25 pt) from the last kept point, or its pressure moved by at least 4/255, and always keep the
 * first and last point.
 */
export function thinPoints(points: readonly StrokePoint[], minDistance = 5, minPressureDelta = 4 / 255): StrokePoint[] {
  if (points.length <= 2) return points.slice()
  const out: StrokePoint[] = [points[0] as StrokePoint]
  for (let i = 1; i < points.length - 1; i++) {
    const p = points[i] as StrokePoint
    const last = out[out.length - 1] as StrokePoint
    const far = Math.hypot(p.x - last.x, p.y - last.y) >= minDistance
    const pressed = p.p !== undefined && last.p !== undefined && Math.abs(p.p - last.p) >= minPressureDelta
    if (far || pressed) out.push(p)
  }
  out.push(points[points.length - 1] as StrokePoint)
  return out
}
