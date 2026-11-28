import { newId, nextOccurrence, parseRule } from "@personal/core"
import { describe, expect, it } from "vitest"
import { events, parseIcs, prop, unescapeText, type IcsComponent } from "../../test/ics-check"
import { buildCalendar, formatRrule, MAX_EVENTS, planRecurrence, type FeedRow } from "./feed"
import { vtimezone } from "./zone"

const NOW = Date.parse("2026-11-28T12:00:00.000Z")
const stamps = { created_at: "2026-11-20T10:00:00.000Z", updated_at: "2026-11-21T10:00:00.000Z" }

function reminder(over: Record<string, unknown> = {}, id = newId()): FeedRow {
  return {
    tbl: "reminders",
    id,
    data: { ...stamps, target_type: "standalone", target_id: id, title: "Call mum", fire_at: "2026-11-29T08:00:00.000Z", timezone: "Africa/Lagos", status: "scheduled", ...over },
  }
}

function task(over: Record<string, unknown> = {}, id = newId()): FeedRow {
  return {
    tbl: "tasks",
    id,
    data: { ...stamps, title: "Pay electricity bill", due_at: "2026-11-30T23:00:00.000Z", due_has_time: false, priority: "none", status: "open", flagged: false, sort_order: 1, ...over },
  }
}

const settings = (timezone = "Africa/Lagos"): FeedRow => ({ tbl: "settings", id: "user-1", data: { ...stamps, timezone } })
const lockedNote = (id = newId()): FeedRow => ({ tbl: "notes", id, data: { locked: true } })

const build = (rows: FeedRow[]) => {
  const text = buildCalendar(rows, NOW)
  return { text, cal: parseIcs(text) }
}
const byUid = (cal: IcsComponent, uid: string) => events(cal).find((e) => prop(e, "UID")?.value === uid)
const summaries = (cal: IcsComponent) => events(cal).map((e) => unescapeText(prop(e, "SUMMARY")!.value))
const block = (cal: IcsComponent, name: string) => cal.children.filter((c) => c.name === name)

describe("buildCalendar: structure", () => {
  it("is a valid calendar with a name and refresh hint even when empty", () => {
    const { cal } = build([settings()])
    expect(prop(cal, "VERSION")?.value).toBe("2.0")
    expect(prop(cal, "X-WR-CALNAME")?.value).toBe("Personal")
    expect(prop(cal, "X-WR-TIMEZONE")?.value).toBe("Africa/Lagos")
    expect(events(cal)).toHaveLength(0)
  })

  it("writes a one-off reminder at its UTC time with a stable UID", () => {
    const r = reminder()
    const { cal } = build([settings(), r])
    const e = byUid(cal, `${r.id}@personal`)!
    expect(prop(e, "DTSTART")?.value).toBe("20261129T080000Z")
    expect(prop(e, "DURATION")?.value).toBe("PT15M")
    expect(prop(e, "DTSTAMP")?.value).toBe("20261121T100000Z")
    expect(prop(e, "SUMMARY")?.value).toBe("Call mum")
    expect(prop(e, "TRANSP")?.value).toBe("TRANSPARENT")
    expect(prop(e, "RRULE")).toBeUndefined()
    // Same input, same output: calendar apps see no churn between refreshes.
    expect(buildCalendar([settings(), r], NOW)).toBe(buildCalendar([settings(), r], NOW + 3_600_000))
  })

  it("leaves out done, cancelled and deleted reminders and done or deleted tasks", () => {
    const { cal } = build([
      settings(),
      reminder({ status: "done", title: "A" }),
      reminder({ status: "cancelled", title: "B" }),
      reminder({ deleted_at: "2026-11-22T00:00:00.000Z", title: "C" }),
      task({ status: "done", title: "D" }),
      task({ deleted_at: "2026-11-22T00:00:00.000Z", title: "E" }),
      task({ due_at: null, title: "F" }),
      reminder({ title: "Kept reminder" }),
      task({ title: "Kept task" }),
    ])
    expect(summaries(cal).sort()).toEqual(["Kept reminder", "Kept task"])
  })

  it("escapes titles and folds long ones", () => {
    const title = 'Buy milk, eggs; bread\\butter\nand "jam" ' + "very long ".repeat(20)
    const { text, cal } = build([settings(), reminder({ title })])
    expect(unescapeText(prop(events(cal)[0]!, "SUMMARY")!.value)).toBe(title)
    expect(text).toContain("SUMMARY:Buy milk\\, eggs\\; bread\\\\butter\\nand \"jam\"")
    expect(text).toContain("\r\n ")
  })

  it("adds early alerts as VALARMs", () => {
    const { cal } = build([settings(), reminder({ alerts_before: [10, 60, 10] })])
    const alarms = events(cal)[0]!.children.filter((c) => c.name === "VALARM")
    expect(alarms.map((a) => prop(a, "TRIGGER")?.value)).toEqual(["-PT10M", "-PT60M"])
    expect(alarms.every((a) => prop(a, "ACTION")?.value === "DISPLAY")).toBe(true)
  })

  it("stops at MAX_EVENTS", () => {
    const rows = [settings(), ...Array.from({ length: MAX_EVENTS + 5 }, () => reminder())]
    expect(events(build(rows).cal)).toHaveLength(MAX_EVENTS)
  })
})

describe("buildCalendar: tasks", () => {
  it("writes a date-only task as an all-day event on the user's local date", () => {
    // Local midnight 1 Dec in Lagos is 23:00 UTC on 30 Nov.
    const t = task()
    const e = byUid(build([settings(), t]).cal, `${t.id}@personal`)!
    expect(prop(e, "DTSTART")).toEqual({ name: "DTSTART", params: { VALUE: "DATE" }, value: "20261201" })
    expect(prop(e, "DTEND")).toEqual({ name: "DTEND", params: { VALUE: "DATE" }, value: "20261202" })
  })

  it("uses the time zone in settings for all-day dates", () => {
    // Local midnight 1 Dec in Tokyo is 15:00 UTC on 30 Nov.
    const t = task({ due_at: "2026-11-30T15:00:00.000Z" })
    const e = byUid(build([settings("Asia/Tokyo"), t]).cal, `${t.id}@personal`)!
    expect(prop(e, "DTSTART")?.value).toBe("20261201")
    expect(prop(e, "DTEND")?.value).toBe("20261202")
  })

  it("rolls the end date over month and year ends", () => {
    const t = task({ due_at: "2026-12-30T23:00:00.000Z" })
    const e = events(build([settings(), t]).cal)[0]!
    expect(prop(e, "DTSTART")?.value).toBe("20261231")
    expect(prop(e, "DTEND")?.value).toBe("20270101")
  })

  it("writes a timed task at its UTC time", () => {
    const t = task({ due_at: "2026-12-01T15:30:00.000Z", due_has_time: true })
    const e = events(build([settings(), t]).cal)[0]!
    expect(prop(e, "DTSTART")).toEqual({ name: "DTSTART", params: {}, value: "20261201T153000Z" })
  })

  it("shows a task and its one-off reminder at the same time once, with the reminder's alerts", () => {
    const t = task({ due_at: "2026-12-01T15:30:00.000Z", due_has_time: true })
    const r = reminder({ target_type: "task", target_id: t.id, title: "Pay electricity bill", fire_at: "2026-12-01T15:30:00.000Z", alerts_before: [15] })
    const other = reminder({ target_type: "task", target_id: t.id, title: "Pay electricity bill", fire_at: "2026-12-01T09:00:00.000Z" })
    const { cal } = build([settings(), t, r, other])
    expect(events(cal)).toHaveLength(2)
    const e = byUid(cal, `${t.id}@personal`)!
    expect(e.children.map((a) => prop(a, "TRIGGER")?.value)).toEqual(["-PT15M"])
    expect(byUid(cal, `${other.id}@personal`)).toBeDefined()
  })
})

describe("buildCalendar: locked notes", () => {
  it("never writes anything from a locked note", () => {
    const noteId = newId()
    const inNote = task({ title: "Secret task in locked note", note_id: noteId, due_at: "2026-12-02T10:00:00.000Z", due_has_time: true })
    const rows = [
      settings(),
      // The feed query reads notes for their id only, but even a title here must not leak.
      { tbl: "notes", id: noteId, data: { locked: true, title: "Secret note title" } },
      reminder({ target_type: "note", target_id: noteId, title: "Secret note title" }),
      reminder({ target_type: "task", target_id: inNote.id, title: "Secret task in locked note" }),
      inNote,
    ]
    const { text, cal } = build(rows)
    expect(text).not.toContain("Secret")
    expect(summaries(cal).sort()).toEqual(["Reminder", "Reminder", "Task"])
  })

  it("keeps the title of a reminder on an unlocked note", () => {
    const noteId = newId()
    const { cal } = build([settings(), lockedNote(), reminder({ target_type: "note", target_id: noteId, title: "Read the draft" })])
    expect(summaries(cal)).toEqual(["Read the draft"])
  })
})

describe("buildCalendar: repeating reminders", () => {
  it("writes a daily reminder in Lagos as RRULE with TZID and a fixed-offset VTIMEZONE", () => {
    const r = reminder({ recurrence_rule: "FREQ=DAILY", fire_at: "2026-11-01T08:00:00.000Z" })
    const { cal } = build([settings(), r])
    const e = byUid(cal, `${r.id}@personal`)!
    expect(prop(e, "DTSTART")).toEqual({ name: "DTSTART", params: { TZID: "Africa/Lagos" }, value: "20261101T090000" })
    expect(prop(e, "RRULE")?.value).toBe("FREQ=DAILY")
    const [tz] = block(cal, "VTIMEZONE")
    expect(prop(tz!, "TZID")?.value).toBe("Africa/Lagos")
    const std = tz!.children[0]!
    expect(std.name).toBe("STANDARD")
    expect(prop(std, "TZOFFSETTO")?.value).toBe("+0100")
    expect(prop(std, "TZOFFSETFROM")?.value).toBe("+0100")
  })

  it("translates interval and weekdays, with Monday as week start", () => {
    const r = reminder({ recurrence_rule: "FREQ=WEEKLY;INTERVAL=2;BYDAY=WE,MO", fire_at: "2026-11-30T08:00:00.000Z" }) // a Monday
    const e = events(build([settings(), r]).cal)[0]!
    expect(prop(e, "RRULE")?.value).toBe("FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE;WKST=MO")
  })

  it("writes daylight-saving zones with yearly rules (London)", () => {
    const r = reminder({ recurrence_rule: "FREQ=WEEKLY", fire_at: "2026-07-06T08:00:00.000Z", timezone: "Europe/London" })
    const { cal } = build([settings(), r])
    expect(prop(events(cal)[0]!, "DTSTART")).toEqual({ name: "DTSTART", params: { TZID: "Europe/London" }, value: "20260706T090000" })
    const [tz] = block(cal, "VTIMEZONE")
    const parts = tz!.children.map((c) => ({ kind: c.name, from: prop(c, "TZOFFSETFROM")?.value, to: prop(c, "TZOFFSETTO")?.value, start: prop(c, "DTSTART")?.value, rule: prop(c, "RRULE")?.value }))
    expect(parts).toEqual([
      { kind: "DAYLIGHT", from: "+0000", to: "+0100", start: "20260329T010000", rule: "FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU" },
      { kind: "STANDARD", from: "+0100", to: "+0000", start: "20261025T020000", rule: "FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU" },
    ])
  })

  it("writes daylight-saving zones with nth-weekday rules (New York, Sydney)", () => {
    const ny = vtimezone("America/New_York", NOW)!
    expect(ny).toContain("RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=2SU")
    expect(ny).toContain("RRULE:FREQ=YEARLY;BYMONTH=11;BYDAY=1SU")
    expect(ny).toContain("DTSTART:20260308T020000")
    const syd = vtimezone("Australia/Sydney", NOW)!
    expect(syd).toContain("RRULE:FREQ=YEARLY;BYMONTH=4;BYDAY=1SU")
    expect(syd).toContain("RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=1SU")
  })

  it("uses the reminder's own time zone over the user's", () => {
    const r = reminder({ recurrence_rule: "FREQ=DAILY", timezone: "Asia/Tokyo", fire_at: "2026-11-01T00:00:00.000Z" })
    const e = events(build([settings("Europe/London"), r]).cal)[0]!
    expect(prop(e, "DTSTART")).toEqual({ name: "DTSTART", params: { TZID: "Asia/Tokyo" }, value: "20261101T090000" })
  })

  it("adds a one-off first event when the first time is not on a chosen weekday", () => {
    // 1 Dec 2026 is a Tuesday; the rule repeats on Mondays and Fridays.
    const r = reminder({ recurrence_rule: "FREQ=WEEKLY;BYDAY=MO,FR", fire_at: "2026-12-01T08:00:00.000Z" })
    const { cal } = build([settings(), r])
    const first = byUid(cal, `${r.id}-first@personal`)!
    expect(prop(first, "DTSTART")?.value).toBe("20261201T080000Z")
    expect(prop(first, "RRULE")).toBeUndefined()
    const series = byUid(cal, `${r.id}@personal`)!
    // Next chosen day after Tuesday 1 Dec is Friday 4 Dec (recurrence.ts nextOccurrence).
    expect(prop(series, "DTSTART")?.value).toBe("20261204T090000")
    expect(prop(series, "RRULE")?.value).toBe("FREQ=WEEKLY;BYDAY=MO,FR;WKST=MO")
  })

  it("lists monthly reminders on the 31st one by one (RRULE would skip short months)", () => {
    const r = reminder({ recurrence_rule: "FREQ=MONTHLY", fire_at: "2026-10-31T08:00:00.000Z" })
    const { cal } = build([settings(), r])
    expect(events(cal).some((e) => prop(e, "RRULE"))).toBe(false)
    // Window: 7 days back to 60 days ahead. 31 Oct is outside; the app moves to the 30th after November.
    const expected: string[] = []
    let at: string | null = "2026-10-31T08:00:00.000Z"
    while (at && Date.parse(at) <= NOW + 60 * 86_400_000) {
      if (Date.parse(at) >= NOW - 7 * 86_400_000) expected.push(at)
      at = nextOccurrence("FREQ=MONTHLY", at, "Africa/Lagos")
    }
    expect(expected.length).toBeGreaterThan(1)
    const starts = events(cal).map((e) => prop(e, "DTSTART")!.value)
    expect(starts).toEqual(expected.map((iso) => iso.replace(/[-:]/g, "").replace(/\.\d{3}/, "")))
    expect(starts).toEqual(["20261130T080000Z", "20261230T080000Z"])
    expect(new Set(events(cal).map((e) => prop(e, "UID")!.value)).size).toBe(starts.length)
  })

  it("treats an unreadable rule as a one-off", () => {
    const r = reminder({ recurrence_rule: "FREQ=HOURLY" })
    const e = events(build([settings(), r]).cal)[0]!
    expect(prop(e, "RRULE")).toBeUndefined()
    expect(prop(e, "DTSTART")?.value).toBe("20261129T080000Z")
  })

  it("plans RRULE for the shapes it can express and expansion for the rest", () => {
    const plan = (rule: string, fireAt: string, tz = "Africa/Lagos") => {
      const p = parseRule(rule)
      if (!p.ok) throw new Error("bad rule")
      return planRecurrence(p.value, Date.parse(fireAt), tz, NOW).kind
    }
    expect(plan("FREQ=MONTHLY", "2026-11-28T08:00:00.000Z")).toBe("rrule")
    expect(plan("FREQ=MONTHLY", "2026-11-29T08:00:00.000Z")).toBe("expand")
    expect(plan("FREQ=YEARLY", "2028-02-29T08:00:00.000Z")).toBe("expand")
    expect(plan("FREQ=YEARLY", "2028-02-28T08:00:00.000Z")).toBe("rrule")
    expect(formatRrule({ freq: "YEARLY", interval: 3, byDay: [] })).toBe("FREQ=YEARLY;INTERVAL=3")
  })
})

describe("buildCalendar: cost", () => {
  it("builds a 500-record feed in a few milliseconds", () => {
    const rows: FeedRow[] = [settings()]
    for (let i = 0; i < 10; i++) rows.push(lockedNote())
    for (let i = 0; i < 200; i++) rows.push(task({ title: `Task ${i}, with a longer title to fold now and then ${"x".repeat(i % 60)}`, due_has_time: i % 2 === 0, due_at: new Date(NOW + i * 3_600_000).toISOString() }))
    for (let i = 0; i < 190; i++) rows.push(reminder({ title: `Reminder ${i}`, fire_at: new Date(NOW + i * 1_800_000).toISOString(), alerts_before: [10] }))
    for (let i = 0; i < 60; i++) rows.push(reminder({ title: `Daily ${i}`, recurrence_rule: "FREQ=DAILY", fire_at: "2026-01-05T07:00:00.000Z" }))
    for (let i = 0; i < 30; i++) rows.push(reminder({ title: `Weekly ${i}`, recurrence_rule: "FREQ=WEEKLY;BYDAY=MO,TH", timezone: "Europe/London", fire_at: "2026-01-05T09:00:00.000Z" }))
    for (let i = 0; i < 9; i++) rows.push(reminder({ title: `Month end ${i}`, recurrence_rule: "FREQ=MONTHLY", fire_at: "2026-01-31T08:00:00.000Z" }))
    expect(rows).toHaveLength(500)

    buildCalendar(rows, NOW) // warm up (time zone facts are cached per isolate)
    // CPU time of this thread, not wall time, so a busy machine or other test files running
    // at the same time do not fail the test.
    const cpu = (prev?: NodeJS.CpuUsage) => (process.threadCpuUsage ? process.threadCpuUsage(prev) : process.cpuUsage(prev))
    const runs = 20
    const before = cpu()
    for (let i = 0; i < runs; i++) expect(buildCalendar(rows, NOW).length).toBeGreaterThan(10_000)
    const used = cpu(before)
    const perBuildMs = (used.user + used.system) / 1000 / runs
    console.log(`calendar feed, 500 records: ${perBuildMs.toFixed(2)} ms CPU per build`)
    // Workers free plan: 10 ms CPU per request in total. The feed must use a small part of it.
    expect(perBuildMs).toBeLessThan(5)
    parseIcs(buildCalendar(rows, NOW))
  })
})
