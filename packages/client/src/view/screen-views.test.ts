import { describe, expect, it } from "vitest"
import type { Stored } from "../data/db"
import { listColourToken } from "./list-colours"
import { filterNotes, noteFolderLabel } from "./notes-view"
import { timeZoneChoices, timeZoneLabel } from "./time-zones"
import { upcomingView } from "./upcoming-view"
import { inputToYmd, ymdToInput } from "./local-date"

const TZ = "Africa/Lagos" // UTC+1
// Tuesday 3 Nov 2026, 10:00 in Lagos.
const NOW = new Date("2026-11-03T09:00:00Z")

const base = { created_at: "", updated_at: "", deleted_at: null, field_hlc: {} }
const note = (id: string, title: string, extra: Partial<Stored<"notes">> = {}) =>
  ({ ...base, id, title, plain_text: "", folder_id: null, colour: null, pinned: false, favourite: false, locked: false, ...extra }) as unknown as Stored<"notes">
const folder = (id: string, name: string, parent_id: string | null = null) => ({ ...base, id, name, parent_id, colour: null, sort_order: 0 }) as unknown as Stored<"folders">
const tag = (id: string, name: string) => ({ ...base, id, name }) as unknown as Stored<"tags">
const task = (id: string, due_at: string) => ({ ...base, id, title: id, due_at, due_has_time: true, status: "open" }) as unknown as Stored<"tasks">

describe("listColourToken", () => {
  it("uses known colours, grey for the Inbox and blue otherwise", () => {
    expect(listColourToken("warn")).toBe("warn")
    expect(listColourToken("#ff0000")).toBe("brand-blue")
    expect(listColourToken(null, true)).toBe("ink-muted")
  })
})

describe("filterNotes", () => {
  const notes = [note("a", "Market list", { plain_text: "Rice", pinned: true }), note("b", "Talk ideas"), note("c", "Plans")]
  const noteTags = new Map([["c", [tag("t", "work")]]])
  it("matches title, text and tags, with or without #", () => {
    expect(filterNotes(notes, { query: "rice", pinnedOnly: false, noteTags }).map((n) => n.id)).toEqual(["a"])
    expect(filterNotes(notes, { query: "#wor", pinnedOnly: false, noteTags }).map((n) => n.id)).toEqual(["c"])
    expect(filterNotes(notes, { query: "", pinnedOnly: true, noteTags }).map((n) => n.id)).toEqual(["a"])
  })
})

describe("noteFolderLabel", () => {
  const folders = [folder("w", "Work"), folder("m", "Meetings", "w")]
  it("shows the folder path, or only the part below the open folder", () => {
    expect(noteFolderLabel(note("n", "x", { folder_id: "m" }), folders)).toBe("Work · Meetings")
    expect(noteFolderLabel(note("n", "x", { folder_id: "m" }), folders, folders[0])).toBe("Meetings")
    expect(noteFolderLabel(note("n", "x", { folder_id: "w" }), folders, folders[0])).toBeUndefined()
  })
})

describe("upcomingView", () => {
  const tasks = [task("wed", "2026-11-04T10:00:00.000Z"), task("thu", "2026-11-05T10:00:00.000Z"), task("dec", "2026-12-02T10:00:00.000Z")]
  it("starts the strip tomorrow and groups by day", () => {
    const v = upcomingView(tasks, NOW, TZ, 0, null)
    expect(v.strip[0]).toMatchObject({ date: { year: 2026, month: 11, day: 4 }, diff: 1, hasTasks: true })
    expect(v.strip[3]?.hasTasks).toBe(false)
    expect(v.sections.map((s) => s.label)).toEqual(["Tomorrow · Wed 4 Nov", "Thu 5 Nov", "Wed 2 Dec"])
    expect(v.months).toHaveLength(6)
  })

  it("shows one picked day, or a later month from its 1st", () => {
    expect(upcomingView(tasks, NOW, TZ, 0, 2).sections.map((s) => s.tasks[0]?.id)).toEqual(["thu"])
    const dec = upcomingView(tasks, NOW, TZ, 1, null)
    expect(dec.shown).toEqual({ year: 2026, month: 12 })
    expect(dec.strip[0]?.date).toEqual({ year: 2026, month: 12, day: 1 })
    expect(dec.sections.map((s) => s.tasks[0]?.id)).toEqual(["dec"])
  })
})

describe("timeZoneChoices", () => {
  it("falls back to a built-in list and always includes the current zone", () => {
    const zones = timeZoneChoices("Africa/Lagos", () => undefined)
    expect(zones).toContain("Europe/London")
    expect(zones).toContain("Africa/Lagos")
    expect(timeZoneChoices("Asia/Kabul", () => ["UTC"])).toEqual(["Asia/Kabul", "UTC"])
    expect(timeZoneLabel("America/New_York")).toBe("America/New York")
  })
})

describe("ymdToInput / inputToYmd", () => {
  it("round-trips a calendar day", () => {
    expect(ymdToInput({ year: 2026, month: 3, day: 9 })).toBe("2026-03-09")
    expect(inputToYmd("2026-03-09")).toEqual({ year: 2026, month: 3, day: 9 })
    expect(inputToYmd("9 March")).toBeNull()
  })
})
