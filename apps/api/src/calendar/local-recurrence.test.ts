import { nextOccurrence, parseRule, zonedToUtc, type DayCode } from "@personal/core"
import fc from "fast-check"
import { describe, expect, it } from "vitest"
import { expandOccurrences } from "./local-recurrence"
import { localAt, offsetAt, offsetMinutes, zoneInfo } from "./zone"

const NOW = Date.parse("2026-11-28T12:00:00.000Z")
const DAY = 86_400_000
const ZONES = ["Africa/Lagos", "Europe/London", "America/New_York", "Asia/Kolkata", "Australia/Sydney", "UTC"]
const CODES: DayCode[] = ["MO", "TU", "WE", "TH", "FR", "SA", "SU"]

const ruleArb = fc.oneof(
  fc.record({ freq: fc.constantFrom("DAILY", "MONTHLY", "YEARLY"), interval: fc.integer({ min: 1, max: 3 }) }).map((r) => `FREQ=${r.freq};INTERVAL=${r.interval}`),
  fc
    .record({ interval: fc.integer({ min: 1, max: 3 }), days: fc.subarray(CODES) })
    .map((r) => `FREQ=WEEKLY;INTERVAL=${r.interval}${r.days.length ? `;BYDAY=${r.days.join(",")}` : ""}`),
)

describe("expandOccurrences", () => {
  it("lists the same times as nextOccurrence in packages/core", () => {
    fc.assert(
      fc.property(
        ruleArb,
        fc.constantFrom(...ZONES),
        // Daytime only: at 1–3 am on a clock-change day the two may pick different sides of the gap.
        fc.record({ month: fc.integer({ min: 1, max: 12 }), day: fc.integer({ min: 1, max: 31 }), hour: fc.integer({ min: 6, max: 22 }), minute: fc.constantFrom(0, 15, 30, 45) }),
        fc.integer({ min: -400, max: 30 }),
        (rule, tz, wall, startOffsetDays) => {
          const parsed = parseRule(rule)
          if (!parsed.ok) throw new Error(rule)
          const start = new Date(NOW + startOffsetDays * DAY)
          const fireAt = zonedToUtc({ year: start.getUTCFullYear(), month: wall.month, day: Math.min(wall.day, 28), hour: wall.hour, minute: wall.minute }, tz).getTime()
          const from = NOW - 7 * DAY
          const until = NOW + 60 * DAY
          const expected: number[] = []
          let at: string | null = new Date(fireAt).toISOString()
          for (let guard = 0; at && guard < 5000; guard++) {
            const ms = Date.parse(at)
            if (ms > until) break
            if (ms >= from) expected.push(ms)
            at = nextOccurrence(rule, at, tz)
          }
          expect(expandOccurrences(parsed.value, fireAt, zoneInfo(tz, NOW), from, until, 10_000)).toEqual(expected)
        },
      ),
      { numRuns: 300 },
    )
  })

  it("lists month-end reminders the way the app moves them in short months", () => {
    const parsed = parseRule("FREQ=MONTHLY")
    if (!parsed.ok) throw new Error()
    const fireAt = Date.parse("2026-01-31T08:00:00.000Z")
    const got = expandOccurrences(parsed.value, fireAt, zoneInfo("Africa/Lagos", NOW), fireAt, Date.parse("2026-06-01T00:00:00.000Z"), 100)
    expect(got.map((t) => new Date(t).toISOString().slice(0, 10))).toEqual(["2026-01-31", "2026-02-28", "2026-03-28", "2026-04-28", "2026-05-28"])
  })

  it("respects the limit", () => {
    const parsed = parseRule("FREQ=DAILY")
    if (!parsed.ok) throw new Error()
    expect(expandOccurrences(parsed.value, NOW, zoneInfo("UTC", NOW), NOW, NOW + 100 * DAY, 5)).toHaveLength(5)
  })
})

describe("zone arithmetic", () => {
  it("matches Intl for any instant", () => {
    fc.assert(
      fc.property(fc.constantFrom(...ZONES, "Asia/Kathmandu", "America/St_Johns", "Australia/Lord_Howe"), fc.integer({ min: -800, max: 800 }), fc.integer({ min: 0, max: 95 }), (tz, days, quarter) => {
        const t = Date.UTC(2026, 0, 1) + days * DAY + quarter * 15 * 60_000
        const info = zoneInfo(tz, NOW)
        expect(offsetAt(info, t)).toBe(offsetMinutes(t, tz))
        const l = localAt(info, t)
        const d = new Date(t + offsetMinutes(t, tz) * 60_000)
        expect([l.year, l.month, l.day, l.hour, l.minute]).toEqual([d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate(), d.getUTCHours(), d.getUTCMinutes()])
      }),
      { numRuns: 400 },
    )
  })
})
