import fc from "fast-check"
import { describe, expect, it } from "vitest"
import { compareRanked, isRank, rankBetween, RANK_DIGITS, spreadRanks } from "./rank"

const RUNS = Number((globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env.CONVERGENCE_RUNS ?? 500)
const rankArb = fc.stringMatching(/^[0-9A-Za-z]{0,20}[1-9A-Za-z]$/)

describe("rank (fractional index)", { timeout: 600_000 }, () => {
  it("a rank between any two ranks is strictly between them", () => {
    fc.assert(
      fc.property(fc.option(rankArb, { nil: null }), fc.option(rankArb, { nil: null }), (x, y) => {
        let [a, b] = [x, y]
        if (a !== null && b !== null && a > b) [a, b] = [b, a]
        const mid = rankBetween(a, b)
        if (a !== null && b !== null && a.replace(/0+$/, "") === b.replace(/0+$/, "")) {
          expect(mid).toBeNull()
          return
        }
        expect(mid).not.toBeNull()
        expect(isRank(mid)).toBe(true)
        expect(mid!.endsWith("0")).toBe(false)
        if (a !== null) expect(a < mid!).toBe(true)
        if (b !== null) expect(mid! < b).toBe(true)
      }),
      { numRuns: RUNS * 4 },
    )
  })

  it("random insert sequences keep a strict order until the length cap, then say there is no room", () => {
    fc.assert(
      fc.property(fc.array(fc.nat(), { minLength: 1, maxLength: 300 }), (positions) => {
        const list: string[] = []
        for (const pos of positions) {
          const at = pos % (list.length + 1)
          const r = rankBetween(list[at - 1] ?? null, list[at] ?? null)
          if (r === null) {
            // No room only when the result would pass 64 characters; re-spacing always works.
            const spread = spreadRanks(list.length + 1)
            expect(spread).toEqual([...spread].sort())
            list.splice(0, list.length, ...spread)
            continue
          }
          list.splice(at, 0, r)
        }
        for (let i = 1; i < list.length; i++) expect(list[i - 1]! < list[i]!).toBe(true)
      }),
      { numRuns: RUNS },
    )
  })

  it("inserting at the front over and over reaches the cap and returns null instead of a long rank", () => {
    let first: string | null = null
    let steps = 0
    for (;;) {
      const r = rankBetween(null, first)
      if (r === null) break
      first = r
      steps++
    }
    expect(steps).toBeGreaterThan(300)
    expect(first!.length).toBeLessThanOrEqual(64)
  })

  it("spreads ranks evenly and validly", () => {
    for (const n of [1, 2, 10, 61, 62, 500, 4000]) {
      const r = spreadRanks(n)
      expect(r).toHaveLength(n)
      expect(new Set(r).size).toBe(n)
      for (let i = 1; i < n; i++) expect(r[i - 1]! < r[i]!).toBe(true)
      for (const x of r) expect(isRank(x) && !x.endsWith("0")).toBe(true)
    }
    expect(RANK_DIGITS).toBe([...RANK_DIGITS].sort().join(""))
  })

  it("refuses bad input and ties break by id", () => {
    expect(rankBetween("b", "a")).toBeNull()
    expect(rankBetween("a", "a")).toBeNull()
    expect(rankBetween("1", "10")).toBeNull()
    expect(rankBetween("a-b", null)).toBeNull()
    expect([{ rank: "V", id: "b" }, { rank: "V", id: "a" }, { rank: "U", id: "z" }].sort(compareRanked).map((x) => x.id)).toEqual(["z", "a", "b"])
  })
})
