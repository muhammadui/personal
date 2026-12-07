import { DEFAULT_PEN, type CanvasPointer } from "@personal/client"
import { describe, expect, it, vi } from "vitest"
import { colors } from "../theme/tokens"
import { inkFill, tokenReader } from "./ink-colours"
import { createPenSettings, PEN_KEY } from "./pen-settings"
import { hairlinePt, ringsSvg, shapeSvg, viewTransform, visibleRect } from "./skia-geometry"
import { pointerKind, TouchInput, type TouchEventLike } from "./touch-input"

const touches = (pointerType: number, changed: [number, number, number][], all = changed): TouchEventLike => ({
  pointerType,
  changedTouches: changed.map(([id, x, y]) => ({ id, x, y })),
  allTouches: all.map(([id, x, y]) => ({ id, x, y })),
})

function sink() {
  const log: string[] = []
  const last: CanvasPointer[] = []
  const rec = (kind: string) => (p: CanvasPointer, cancelled?: boolean) => {
    log.push(`${kind}:${p.id}:${p.type}${cancelled ? ":cancel" : ""}`)
    last.push(p)
  }
  return { log, last, down: rec("down"), move: rec("move"), up: rec("up") }
}

describe("touch input (react-native-gesture-handler to canvas pointers)", () => {
  it("maps RNGH pointer types: stylus is a pen, mouse a mouse, everything else a finger", () => {
    expect(pointerKind(1)).toBe("pen")
    expect(pointerKind(2)).toBe("mouse")
    expect(pointerKind(0)).toBe("touch")
    expect(pointerKind(4)).toBe("touch")
  })

  it("reports each finger by id, so two fingers make a pinch", () => {
    const s = sink()
    const input = new TouchInput(s, () => 1)
    input.down(touches(0, [[1, 10, 10]]))
    input.down(touches(0, [[2, 90, 10]], [[1, 10, 10], [2, 90, 10]]))
    input.move(touches(0, [[2, 100, 10]], [[1, 10, 10], [2, 100, 10]]))
    input.up(touches(0, [[1, 10, 10]]))
    input.up(touches(0, [[2, 100, 10]]))
    expect(s.log).toEqual(["down:1:touch", "down:2:touch", "move:1:touch", "move:2:touch", "up:1:touch", "up:2:touch"])
  })

  it("keeps a pointer's kind from its down event, and ignores pointers it never saw go down", () => {
    const s = sink()
    const input = new TouchInput(s, () => 1)
    input.down(touches(1, [[5, 0, 0]]))
    // A palm lands while the pen is down; RNGH may tag the move with the pen's type.
    input.down(touches(0, [[6, 50, 50]], [[5, 0, 0], [6, 50, 50]]))
    input.move(touches(1, [[5, 1, 1]], [[5, 1, 1], [6, 51, 51], [7, 9, 9]]))
    expect(s.log).toEqual(["down:5:pen", "down:6:touch", "move:5:pen", "move:6:touch"])
  })

  it("passes a stylus's pressure on to pen samples, not to fingers", () => {
    const s = sink()
    const input = new TouchInput(s, () => 1)
    input.down(touches(1, [[1, 0, 0]]))
    input.stylusPressure(0.9)
    input.move(touches(1, [[1, 5, 5]]))
    input.stylusPressure(Number.NaN)
    input.stylusPressure(0)
    input.move(touches(1, [[1, 6, 6]]))
    input.up(touches(1, [[1, 6, 6]]))
    input.down(touches(0, [[2, 0, 0]]))
    expect(s.last.map((p) => p.pressure)).toEqual([0.5, 0.9, 0.9, 0.9, 0.5])
  })

  it("cancels every pointer still down when the view goes away", () => {
    const s = sink()
    const input = new TouchInput(s, () => 1)
    input.down(touches(0, [[1, 0, 0]]))
    input.down(touches(1, [[2, 0, 0]]))
    input.cancelAll()
    input.up(touches(0, [[1, 0, 0]]))
    expect(s.log).toEqual(["down:1:touch", "down:2:pen", "up:1:touch:cancel", "up:2:pen:cancel"])
  })
})

describe("Skia geometry", () => {
  it("writes shapes as SVG path data, one closed subpath per ring, and skips rings too small to fill", () => {
    expect(
      shapeSvg([
        [
          [
            [0, 0],
            [10, 0],
            [10, 10.256],
          ],
          [
            [1, 1],
            [2, 2],
          ],
        ],
      ]),
    ).toBe("M0 0L10 0L10 10.26Z")
    expect(
      ringsSvg([
        [
          [0, 0],
          [1, 0],
          [1, 1],
        ],
        [
          [5, 5],
          [6, 5],
          [6, 6],
        ],
      ]),
    ).toBe("M0 0L1 0L1 1ZM5 5L6 5L6 6Z")
  })

  it("maps the view to a transform: screen = (point - origin) x zoom", () => {
    const [tx, ty, s] = viewTransform({ x: 10, y: -20, zoom: 2 })
    expect(tx.translateX + 15 * s.scale).toBe((15 - 10) * 2)
    expect(ty.translateY + 0 * s.scale).toBe((0 + 20) * 2)
  })

  it("keeps paper lines one device pixel wide but never under half a point", () => {
    expect(hairlinePt(1, 2)).toBe(0.5)
    expect(hairlinePt(0.5, 1)).toBe(2)
    expect(hairlinePt(0.25, 2)).toBe(2)
  })

  it("finds the part of a board on screen", () => {
    expect(visibleRect({ x: 100, y: 50, zoom: 2 }, { w: 400, h: 800 })).toEqual({ x: 100, y: 50, w: 200, h: 400 })
  })
})

describe("ink colours", () => {
  it("reads design tokens from the palette, so dark mode is the token swap; unknown tokens fall back to ink", () => {
    const light = tokenReader(colors.light)
    const dark = tokenReader(colors.dark)
    expect(light("brand-blue")).toBe(colors.light.brandBlue)
    expect(dark("brand-blue")).toBe(colors.dark.brandBlue)
    expect(light("note-sand")).toBe(colors.light.noteSand)
    expect(light("no-such-token")).toBe(colors.light.ink)
  })

  it("fills ink from its token, or from a custom colour exactly as stored", () => {
    const token = tokenReader(colors.light)
    expect(inkFill({ colour: "ink-blue", opacity: 1, multiply: false, rgba: null } as never, token)).toBe(colors.light.brandBlue)
    expect(inkFill({ colour: "ink", opacity: 1, multiply: false, rgba: [255, 0, 0, 128] } as never, token)).toBe("rgba(255,0,0,0.502)")
  })
})

describe("pen settings on the phone", () => {
  const memory = (initial: Record<string, string> = {}) => {
    const data = { ...initial }
    return { data, get: (k: string) => data[k] ?? null, set: (k: string, v: string) => void (data[k] = v) }
  }

  it("start from the defaults and keep changes on this device", () => {
    const kv = memory()
    const s = createPenSettings(kv)
    expect(s.read()).toEqual(DEFAULT_PEN)
    s.update({ tool: "highlighter", penThickness: 3 })
    expect(JSON.parse(kv.data[PEN_KEY]!)).toMatchObject({ tool: "highlighter", penThickness: 3 })
    expect(createPenSettings(kv).read()).toMatchObject({ tool: "highlighter", penThickness: 3 })
  })

  it("ignore broken or out-of-range stored values", () => {
    expect(createPenSettings(memory({ [PEN_KEY]: "{not json" })).read()).toEqual(DEFAULT_PEN)
    expect(createPenSettings(memory({ [PEN_KEY]: JSON.stringify({ tool: "laser", penThickness: 9 }) })).read()).toEqual(DEFAULT_PEN)
  })

  it("tell subscribers about changes, and still apply a change the store refuses", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined)
    const s = createPenSettings({
      get: () => null,
      set: () => {
        throw new Error("disk full")
      },
    })
    const seen: string[] = []
    const off = s.subscribe(() => seen.push(s.read().tool))
    s.update({ tool: "eraser" })
    off()
    s.update({ tool: "pen" })
    expect(seen).toEqual(["eraser"])
    expect(s.read().tool).toBe("pen")
    warn.mockRestore()
  })
})
