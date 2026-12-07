import { describe, expect, it } from "vitest"
import { applyAffine, type Bounds } from "./render/outline"
import { groupLines, rewrapParagraph, splitWords, straightenLines, type StrokeBox } from "./tidy"

const box = (key: string, minX: number, minY: number, w = 200, h = 300): StrokeBox => ({ key, bounds: { minX, minY, maxX: minX + w, maxY: minY + h } })
const centre = (b: Bounds) => ({ x: (b.minX + b.maxX) / 2, y: (b.minY + b.maxY) / 2 })

/** Handwriting: `lines` rows of `words` words of 3 letters, each letter its own stroke, sloping by `slope`. */
function writing(lines: number, words: number, opts: { slope?: number; pitch?: number[]; x0?: number } = {}): StrokeBox[] {
  const out: StrokeBox[] = []
  let y = 0
  for (let l = 0; l < lines; l++) {
    let x = opts.x0 ?? 0
    for (let w = 0; w < words; w++) {
      for (let c = 0; c < 3; c++) {
        out.push(box(`l${l}w${w}c${c}`, x, Math.round(y + x * (opts.slope ?? 0))))
        x += 230 // letter gap 30
      }
      x += 250 // word gap ~280
    }
    y += opts.pitch?.[l] ?? 600
  }
  return out
}

describe("tidy handwriting: lines and words", () => {
  it("groups strokes into lines and words", () => {
    const boxes = writing(3, 2)
    const lines = groupLines(boxes)
    expect(lines).toHaveLength(3)
    expect(lines.map((l) => l.boxes.length)).toEqual([6, 6, 6])
    const words = splitWords(lines)
    expect(words).toHaveLength(6)
    expect(words[0]!.boxes.map((b) => b.key)).toEqual(["l0w0c0", "l0w0c1", "l0w0c2"])
  })

  it("a dot over a letter stays in its line", () => {
    const lines = groupLines([box("a", 0, 0), box("b", 230, 0), box("dot", 260, -60, 40, 200)])
    expect(lines).toHaveLength(1)
  })
})

describe("straighten and space lines", () => {
  it("levels a sloping line", () => {
    const boxes = writing(1, 3, { slope: 0.15 })
    const t = straightenLines(boxes)
    const after = boxes.map((b) => {
      const c = centre(b.bounds)
      const [x, y] = applyAffine(c.x, c.y, t.get(b.key)!)
      return { x, y }
    })
    const ys = after.map((p) => p.y)
    expect(Math.max(...ys) - Math.min(...ys)).toBeLessThan(40)
  })

  it("spaces lines evenly, keeping the first line in place", () => {
    const boxes = writing(3, 2, { pitch: [500, 1100] })
    const t = straightenLines(boxes)
    const lineY = (l: number) => {
      const b = boxes.find((x) => x.key === `l${l}w0c0`)!
      return applyAffine(0, centre(b.bounds).y, t.get(b.key)!)[1]
    }
    expect(lineY(0)).toBeCloseTo(150)
    expect(lineY(1) - lineY(0)).toBeCloseTo(lineY(2) - lineY(1))
    expect(lineY(1) - lineY(0)).toBeCloseTo(480) // 1.6 × the 300-unit line height
  })

  it("snaps the spacing to ruled paper", () => {
    const boxes = writing(2, 1, { pitch: [900] })
    const t = straightenLines(boxes, { paperSpacing: 440 })
    const y = (key: string) => applyAffine(0, centre(boxes.find((x) => x.key === key)!.bounds).y, t.get(key)!)[1]
    expect(y("l1w0c0") - y("l0w0c0")).toBeCloseTo(440)
  })
})

describe("rewrap a paragraph", () => {
  it("flows words into a narrower width, in reading order", () => {
    const boxes = writing(1, 4) // one line of four words, each 660 units wide
    const t = rewrapParagraph(boxes, 1700) // room for two words (660 + 280 + 660) per line
    const pos = (key: string) => {
      const b = boxes.find((x) => x.key === key)!
      const [x, y] = applyAffine(b.bounds.minX, b.bounds.minY, t.get(key)!)
      return { x, y }
    }
    expect(pos("l0w0c0")).toEqual({ x: 0, y: 0 })
    expect(pos("l0w1c0").y).toBe(0)
    expect(pos("l0w2c0").x).toBe(0) // wraps to the left edge
    expect(pos("l0w2c0").y).toBeGreaterThan(0)
    expect(pos("l0w3c0").y).toBe(pos("l0w2c0").y)
    // Letters of a word keep their spacing.
    expect(pos("l0w2c1").x - pos("l0w2c0").x).toBe(230)
  })

  it("joins short lines when made wider", () => {
    const boxes = writing(3, 1)
    const t = rewrapParagraph(boxes, 10_000)
    const ys = new Set(boxes.map((b) => applyAffine(0, b.bounds.minY, t.get(b.key)!)[1]))
    expect(ys.size).toBe(1)
  })

  it("a word wider than the width gets its own line", () => {
    const boxes = writing(1, 2)
    const t = rewrapParagraph(boxes, 100)
    const y = (key: string) => applyAffine(0, boxes.find((x) => x.key === key)!.bounds.minY, t.get(key)!)[1]
    expect(y("l0w1c0")).toBeGreaterThan(y("l0w0c0"))
  })

  it("nothing selected, nothing moved", () => {
    expect(rewrapParagraph([], 100).size).toBe(0)
    expect(straightenLines([]).size).toBe(0)
  })
})
