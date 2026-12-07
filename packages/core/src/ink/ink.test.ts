import fc from "fast-check"
import { describe, expect, it } from "vitest"
import {
  composeAffine,
  decodeCut,
  decodePatch,
  decodeStroke,
  encodeCut,
  encodePatch,
  encodeStroke,
  IDENTITY,
  INK_PALETTE,
  INK_RENDER_OPTIONS,
  inkColourIndex,
  makeStrokeKey,
  MAX_STROKE_BYTES,
  strokeSeq,
  STROKE_TOOLS,
  thinPoints,
  type StrokePoint,
  type StrokeTool,
  type StrokeV1,
} from "."

const RUNS = Number((globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env.CONVERGENCE_RUNS ?? 500)

const coord = fc.double({ min: -1_000_000, max: 1_000_000, noNaN: true, noDefaultInfinity: true })
const toolArb = fc.constantFrom(...(Object.keys(STROKE_TOOLS) as StrokeTool[]))

const strokeArb: fc.Arbitrary<StrokeV1> = fc
  .record({
    tool: toolArb,
    colour: fc.nat(40),
    rgba: fc.option(fc.tuple(fc.nat(255), fc.nat(255), fc.nat(255), fc.nat(255)), { nil: null }),
    width: fc.nat(2000),
    opacity: fc.nat(255),
    renderVersion: fc.integer({ min: 0, max: 255 }),
    t0: fc.nat(4_000_000_000_000),
    durationMs: fc.nat(600_000),
    closed: fc.boolean(),
    pressure: fc.boolean(),
    time: fc.boolean(),
    raw: fc.array(fc.record({ x: coord, y: coord, p: fc.double({ min: 0, max: 1, noNaN: true }), dt: fc.nat(500) }), { minLength: 1, maxLength: 200 }),
  })
  .map(({ raw, ...s }) => {
    let t = 0
    const points: StrokePoint[] = raw.map((r, i) => {
      if (i > 0) t += r.dt
      return { x: r.x, y: r.y, p: r.p, t }
    })
    return { ...s, points }
  })

/** A handwriting-like stroke: a smooth random walk sampled every ~8 ms, thinned as at capture. */
const handwritingArb: fc.Arbitrary<StrokeV1> = fc
  .record({
    start: fc.record({ x: fc.integer({ min: 0, max: 11_900 }), y: fc.integer({ min: 0, max: 16_800 }) }),
    n: fc.integer({ min: 6, max: 60 }),
    seed: fc.array(fc.tuple(fc.integer({ min: -6, max: 6 }), fc.integer({ min: -6, max: 6 }), fc.integer({ min: -3, max: 3 }), fc.integer({ min: 6, max: 10 })), {
      minLength: 60,
      maxLength: 60,
    }),
    time: fc.boolean(),
    t0: fc.integer({ min: 0, max: 200_000_000_000 }),
  })
  .map(({ start, n, seed, time, t0 }) => {
    let { x, y } = start
    let vx = 12
    let vy = 0
    let p = 0.5
    let t = 0
    const pts: StrokePoint[] = []
    for (let i = 0; i < n; i++) {
      const [ax, ay, ap, dt] = seed[i] as [number, number, number, number]
      vx = Math.max(-30, Math.min(30, vx + ax))
      vy = Math.max(-30, Math.min(30, vy + ay))
      x += vx
      y += vy
      p = Math.max(0.05, Math.min(1, p + ap / 255))
      t += dt
      pts.push({ x: x + 0.3, y: y - 0.2, p, t })
    }
    const points = thinPoints(pts)
    return { tool: "pen" as const, colour: 0, width: 40, opacity: 255, renderVersion: 1, t0, durationMs: t, pressure: true, time, points }
  })

describe("ink codec (StrokeV1)", { timeout: 600_000 }, () => {
  it("round-trips every stroke within half a unit (pressure within 1/510, times exact)", () => {
    fc.assert(
      fc.property(strokeArb, (s) => {
        const enc = encodeStroke(s)
        if (!enc.ok) return enc.error === "too_large"
        expect(enc.value.length).toBeLessThanOrEqual(MAX_STROKE_BYTES)
        const d = decodeStroke(enc.value)
        expect(d).not.toBeNull()
        expect(d!.tool).toBe(s.tool)
        expect(d!.colour).toBe(s.colour)
        expect(d!.width).toBe(s.width)
        expect(d!.opacity).toBe(s.opacity)
        expect(d!.renderVersion).toBe(s.renderVersion)
        expect(d!.t0).toBe(s.t0)
        expect(d!.durationMs).toBe(s.durationMs)
        expect(d!.closed).toBe(s.closed)
        expect(d!.rgba ?? null).toEqual(s.rgba ?? null)
        expect(d!.points).toHaveLength(s.points.length)
        s.points.forEach((p, i) => {
          const q = d!.points[i]!
          expect(Math.abs(q.x - p.x)).toBeLessThanOrEqual(0.5)
          expect(Math.abs(q.y - p.y)).toBeLessThanOrEqual(0.5)
          if (s.pressure) expect(Math.abs(q.p! - p.p!)).toBeLessThanOrEqual(1 / 510 + 1e-9)
          else expect(q.p).toBeUndefined()
          if (s.time) expect(q.t).toBe(i === 0 ? 0 : p.t)
          else expect(q.t).toBeUndefined()
        })
        // Encoding the decoded stroke gives the same bytes (canonical form).
        const again = encodeStroke(d!)
        expect(again.ok && [...again.value]).toEqual([...enc.value])
        return true
      }),
      { numRuns: RUNS },
    )
  })

  it("the decoder never throws on arbitrary bytes, and returns null or a valid stroke", () => {
    fc.assert(
      fc.property(fc.uint8Array({ maxLength: 300 }), (bytes) => {
        const d = decodeStroke(bytes)
        if (d !== null) {
          expect(d.points.length).toBeGreaterThan(0)
          const enc = encodeStroke(d)
          expect(enc.ok).toBe(true)
        }
        expect(() => decodeCut(bytes)).not.toThrow()
        expect(() => decodePatch(bytes)).not.toThrow()
      }),
      { numRuns: RUNS * 4 },
    )
    // Mutations of valid strokes (truncation, bit flips) too.
    fc.assert(
      fc.property(strokeArb, fc.nat(), fc.nat(255), (s, at, value) => {
        const enc = encodeStroke(s)
        if (!enc.ok) return
        const b = enc.value.slice()
        b[at % b.length] = value
        expect(() => decodeStroke(b)).not.toThrow()
        expect(decodeStroke(enc.value.subarray(0, at % enc.value.length))).toBeNull() // every strict prefix is refused
      }),
      { numRuns: RUNS },
    )
    for (const junk of [undefined, null, 3, "x", [1, 2], {}, new Uint8Array(MAX_STROKE_BYTES + 1)]) expect(decodeStroke(junk)).toBeNull()
  })

  it("refuses strokes it cannot store", () => {
    const base: StrokeV1 = { tool: "pen", colour: 0, width: 40, opacity: 255, renderVersion: 1, t0: 0, durationMs: 0, pressure: false, time: false, points: [] }
    expect(encodeStroke(base).ok).toBe(false)
    expect(encodeStroke({ ...base, points: [{ x: Number.NaN, y: 0 }] }).ok).toBe(false)
    expect(encodeStroke({ ...base, points: [{ x: 0, y: 0 }], opacity: 300 }).ok).toBe(false)
    const huge = encodeStroke({ ...base, pressure: true, time: true, points: Array.from({ length: 10_000 }, (_, i) => ({ x: i * 1e5 * (i % 2 ? 1 : -1), y: -i * 1e5, p: i % 2, t: i * 1000 })) })
    expect(huge.ok ? "ok" : huge.error).toBe("too_large")
  })

  it(`stays within 140 bytes per stroke on average for handwriting-like strokes`, () => {
    const corpus = fc.sample(handwritingArb, { numRuns: 5000, seed: 42 })
    let total = 0
    let points = 0
    for (const s of corpus) {
      const enc = encodeStroke(s)
      if (!enc.ok) throw new Error(enc.message)
      total += enc.value.length
      points += s.points.length
    }
    const avg = total / corpus.length
    console.info(`ink size: ${avg.toFixed(1)} bytes/stroke, ${(total / points).toFixed(2)} bytes/point, ${(points / corpus.length).toFixed(1)} points/stroke`)
    expect(avg).toBeLessThanOrEqual(140)
  })

  it("thinning keeps the ends and drops points closer than 0.25 pt with the same pressure", () => {
    const pts = [
      { x: 0, y: 0, p: 0.5 },
      { x: 1, y: 1, p: 0.5 },
      { x: 2, y: 2, p: 0.6 },
      { x: 10, y: 0, p: 0.6 },
      { x: 11, y: 0, p: 0.6 },
    ]
    expect(thinPoints(pts)).toEqual([pts[0], pts[2], pts[3], pts[4]])
  })
})

describe("ink codec (PatchV1, CutV1)", { timeout: 600_000 }, () => {
  const affine = fc.tuple(...Array.from({ length: 6 }, () => fc.float({ noNaN: true, noDefaultInfinity: true, min: -1e6, max: 1e6 })))
  it("patches round-trip exactly (f32)", () => {
    fc.assert(
      fc.property(affine, fc.option(fc.nat(100), { nil: null }), fc.option(fc.integer({ min: 0, max: 65_535 }), { nil: null }), (a, colour, scale) => {
        const p = { affine: a as unknown as readonly [number, number, number, number, number, number], colour, widthScale: scale === null ? null : scale / 1000 }
        const enc = encodePatch(p)
        expect(enc.ok).toBe(true)
        const d = decodePatch(enc.ok ? enc.value : null)!
        expect(d.affine).toEqual(a.map((v) => Math.fround(v)))
        expect(d.colour ?? null).toBe(colour)
        expect(d.widthScale ?? null).toBe(scale === null ? null : scale / 1000)
      }),
      { numRuns: RUNS },
    )
  })

  it("cuts round-trip within half a unit", () => {
    fc.assert(
      fc.property(fc.nat(10_000), fc.array(fc.record({ x: coord, y: coord }), { minLength: 1, maxLength: 100 }), (radius, points) => {
        const enc = encodeCut({ radius, points })
        expect(enc.ok).toBe(true)
        const d = decodeCut(enc.ok ? enc.value : null)!
        expect(d.radius).toBe(radius)
        points.forEach((p, i) => {
          expect(Math.abs(d.points[i]!.x - p.x)).toBeLessThanOrEqual(0.5)
          expect(Math.abs(d.points[i]!.y - p.y)).toBeLessThanOrEqual(0.5)
        })
      }),
      { numRuns: RUNS },
    )
  })

  it("composes transforms (inner first)", () => {
    const move = [1, 0, 0, 1, 10, 20] as const
    const scale = [2, 0, 0, 2, 0, 0] as const
    expect(composeAffine(move, scale)).toEqual([2, 0, 0, 2, 10, 20])
    expect(composeAffine(scale, move)).toEqual([2, 0, 0, 2, 20, 40])
    expect(composeAffine(IDENTITY, move)).toEqual(move)
  })
})

describe("stroke keys, palette and render options", { timeout: 600_000 }, () => {
  it("keys sort by Lamport sequence and parse back", () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 36 ** 6 - 2 }), fc.integer({ min: 1, max: 36 ** 6 - 2 }), (a, b) => {
        const ka = makeStrokeKey(a)
        const kb = makeStrokeKey(b)
        expect(strokeSeq(ka)).toBe(a)
        if (a < b) expect(ka < kb).toBe(true)
      }),
      { numRuns: RUNS },
    )
    expect(strokeSeq("not a key")).toBe(-1)
  })

  it("the palette holds token names only and render version 1 covers the freehand tools", () => {
    for (const t of INK_PALETTE) expect(t).toMatch(/^[a-z][a-z-]*$/)
    expect(inkColourIndex("ink")).toBe(0)
    expect(Object.keys(INK_RENDER_OPTIONS[1]!).sort()).toEqual(["highlighter", "marker", "pen", "pencil"])
  })

  it("render version 2 keeps every version 1 set and adds the even shape line", () => {
    const v1 = INK_RENDER_OPTIONS[1]!
    const v2 = INK_RENDER_OPTIONS[2]!
    for (const k of ["pen", "pencil", "highlighter", "marker"] as const) expect(v2[k]).toEqual(v1[k])
    expect(v2.shape).toEqual({ thinning: 0, smoothing: 0, streamline: 0, simulatePressure: false, multiply: false })
  })
})
