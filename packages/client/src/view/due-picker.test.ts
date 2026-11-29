import { describe, expect, it } from "vitest"
import { duePresets, dueSummary, formatClock24, parseClock } from "./due-picker"
import { reminderChoiceFor, reminderFireAt } from "./reminder-offset"

const TZ = "Africa/Lagos" // UTC+1
// Tuesday 3 Nov 2026, 10:00 in Lagos.
const NOW = new Date("2026-11-03T09:00:00Z")

describe("parseClock / formatClock24", () => {
  it("reads HH:MM and falls back to 9:00", () => {
    expect(parseClock("16:30")).toEqual({ hour: 16, minute: 30 })
    expect(parseClock("25:00")).toEqual({ hour: 9, minute: 0 })
    expect(parseClock(undefined)).toEqual({ hour: 9, minute: 0 })
    expect(formatClock24({ hour: 7, minute: 5 })).toBe("07:05")
  })
})

describe("duePresets", () => {
  it("offers later today before 6 pm, then tomorrow, Saturday and next Monday at the default time", () => {
    const p = duePresets(NOW, TZ, { hour: 8, minute: 0 })
    expect(p.map((x) => x.id)).toEqual(["later", "tomorrow", "weekend", "next"])
    expect(p[0]).toMatchObject({ date: { year: 2026, month: 11, day: 3 }, time: { hour: 18, minute: 0 } })
    expect(p[1]).toMatchObject({ date: { day: 4 }, time: { hour: 8, minute: 0 } })
    expect(p[2]).toMatchObject({ date: { day: 7 } })
    expect(p[3]).toMatchObject({ date: { day: 9 } })
  })

  it("drops later today in the evening", () => {
    const evening = new Date("2026-11-03T18:30:00Z") // 19:30 Lagos
    expect(duePresets(evening, TZ, { hour: 9, minute: 0 }).map((x) => x.id)).toEqual(["tomorrow", "weekend", "next"])
  })
})

describe("dueSummary", () => {
  const base = { now: NOW, timeZone: TZ }
  it("describes the task due date and reminder", () => {
    expect(dueSummary({ ...base, mode: "task", dueAt: null, time: null, reminder: "none" })).toBe("No due date.")
    expect(dueSummary({ ...base, mode: "task", dueAt: "2026-11-04T15:00:00.000Z", time: { hour: 16, minute: 0 }, reminder: "15" })).toBe(
      "Due Wed 4 Nov, 4:00 pm. Reminder 15 min before, on every device.",
    )
    expect(dueSummary({ ...base, mode: "task", dueAt: "2026-11-03T23:00:00.000Z", time: null, reminder: "at" })).toBe("Due Wed 4 Nov.")
  })

  it("describes a reminder time", () => {
    expect(dueSummary({ ...base, mode: "reminder", dueAt: "2026-11-04T15:00:00.000Z", time: { hour: 16, minute: 0 }, reminder: "at" })).toBe(
      "Reminds you Wed 4 Nov, 4:00 pm, on every device.",
    )
  })
})

describe("reminder offsets", () => {
  it("round-trips the chips", () => {
    const due = "2026-11-04T15:00:00.000Z"
    for (const c of ["at", "15", "60"] as const) expect(reminderChoiceFor(due, reminderFireAt(due, c))).toBe(c)
    expect(reminderFireAt(due, "none")).toBeNull()
    expect(reminderChoiceFor(null, due)).toBe("custom")
  })
})
