import { isValidTimeZone, parseRule, type ParsedRule } from "@personal/core"
import { escapeText, formatDate, formatLocal, formatUtc, joinLines } from "./ics"
import { expandOccurrences, nextLocal } from "./local-recurrence"
import { instantOf, localAt, zoneInfo } from "./zone"

/**
 * The calendar feed (docs/reminders.md "Calendar link"): active reminders and open tasks with a
 * due date, as one iCalendar document. Pure, so it is tested directly.
 *
 * Privacy: nothing from a locked note is ever written. A reminder whose target is a locked note
 * (or a task inside one) shows as "Reminder"; such a task shows as "Task". Only titles are
 * written, never reminder details or task notes.
 */

export type FeedRow = { tbl: string; id: string; data: Record<string, unknown> }

export const DEFAULT_TIMEZONE = "Africa/Lagos"
/** Rules that RRULE cannot express are listed one by one in this window around now. */
export const EXPAND_PAST_DAYS = 7
export const EXPAND_AHEAD_DAYS = 60
/** Upper bound so a huge account cannot blow the CPU budget. */
export const MAX_EVENTS = 3000
const DAY = 86_400_000
const DAY_CODES = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"] as const

// isValidTimeZone builds a new Intl formatter each call (slow); remember answers per isolate.
const zoneValidity = new Map<string, boolean>()
const validZone = (tz: string): boolean => {
  let ok = zoneValidity.get(tz)
  if (ok === undefined) zoneValidity.set(tz, (ok = isValidTimeZone(tz)))
  return ok
}

const str = (v: unknown): string | null => (typeof v === "string" && v !== "" ? v : null)
const isoMs = (v: unknown): number | null => {
  const s = str(v)
  if (!s) return null
  const ms = Date.parse(s)
  return Number.isNaN(ms) ? null : ms
}

export function formatRrule(rule: ParsedRule): string {
  let out = `FREQ=${rule.freq}`
  if (rule.interval !== 1) out += `;INTERVAL=${rule.interval}`
  if (rule.byDay.length > 0) out += `;BYDAY=${rule.byDay.join(",")}`
  // Our weeks start on Monday (packages/core recurrence.ts); it matters when INTERVAL > 1.
  if (rule.freq === "WEEKLY") out += ";WKST=MO"
  return out
}

/**
 * How a repeating reminder goes into the feed.
 * - "rrule": one event with RRULE from `startMs`, plus a one-off event at fire_at when the first
 *   time is not on one of the chosen weekdays (`firstMs`).
 * - "expand": monthly on the 29th–31st and yearly on 29 February move to an earlier day in short
 *   months (recurrence.ts), which RRULE cannot say, so occurrences are listed one by one.
 */
export type RecurrencePlan = { kind: "rrule"; rrule: string; startMs: number; firstMs: number | null } | { kind: "expand" }

export function planRecurrence(rule: ParsedRule, fireAtMs: number, timeZone: string, now: number): RecurrencePlan {
  const zone = zoneInfo(timeZone, now)
  if (!zone.vtimezone) return { kind: "expand" }
  const local = localAt(zone, fireAtMs)
  if (rule.freq === "MONTHLY" && local.day > 28) return { kind: "expand" }
  if (rule.freq === "YEARLY" && local.month === 2 && local.day === 29) return { kind: "expand" }
  const rrule = formatRrule(rule)
  if (rule.freq === "WEEKLY" && rule.byDay.length > 0 && !rule.byDay.includes(DAY_CODES[local.weekday]!)) {
    return { kind: "rrule", rrule, startMs: instantOf(zone, nextLocal(rule, local)), firstMs: fireAtMs }
  }
  return { kind: "rrule", rrule, startMs: fireAtMs, firstMs: null }
}

type Event = {
  uid: string
  stamp: number
  summary: string
  start: string
  /** DURATION or DTEND line. */
  end: string
  rrule?: string
  alarms?: number[]
}

function eventLines(e: Event): string[] {
  const lines = [
    "BEGIN:VEVENT",
    `UID:${e.uid}`,
    `DTSTAMP:${formatUtc(e.stamp)}`,
    e.start,
    e.end,
    `SUMMARY:${escapeText(e.summary)}`,
    "TRANSP:TRANSPARENT",
  ]
  if (e.rrule) lines.push(`RRULE:${e.rrule}`)
  for (const m of e.alarms ?? []) {
    lines.push("BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${escapeText(e.summary)}`, `TRIGGER:-PT${m}M`, "END:VALARM")
  }
  lines.push("END:VEVENT")
  return lines
}

function alarmsOf(d: Record<string, unknown>): number[] {
  if (!Array.isArray(d.alerts_before)) return []
  const out = new Set<number>()
  for (const m of d.alerts_before) if (Number.isInteger(m) && (m as number) > 0 && (m as number) <= 10_080) out.add(m as number)
  return [...out].sort((a, b) => a - b).slice(0, 6)
}

const uid = (id: string, suffix = "") => `${id}${suffix}@personal`
const REMINDER_LENGTH = "DURATION:PT15M"

export function buildCalendar(rows: FeedRow[], now: number): string {
  let userTz = DEFAULT_TIMEZONE
  const lockedNotes = new Set<string>()
  const tasks = new Map<string, Record<string, unknown>>()
  const reminders: FeedRow[] = []
  for (const r of rows) {
    if (r.tbl === "settings") {
      const tz = str(r.data.timezone)
      if (tz && validZone(tz)) userTz = tz
    } else if (r.tbl === "notes") {
      if (r.data.locked === true) lockedNotes.add(r.id)
    } else if (r.tbl === "tasks") {
      if (!r.data.deleted_at) tasks.set(r.id, r.data)
    } else if (r.tbl === "reminders") {
      if (r.data.status === "scheduled" && !r.data.deleted_at) reminders.push(r)
    }
  }
  const inLockedNote = (task: Record<string, unknown> | undefined) => {
    const noteId = task ? str(task.note_id) : null
    return noteId !== null && lockedNotes.has(noteId)
  }
  const listedTask = (t: Record<string, unknown>) => t.status === "open" && isoMs(t.due_at) !== null

  const userZone = zoneInfo(userTz, now)
  const events: Event[] = []
  const zones = new Set<string>()
  const add = (e: Event) => {
    if (events.length < MAX_EVENTS) events.push(e)
  }

  // A one-off reminder on a task at the task's own due time would show twice; keep the task
  // and give it the reminder's early alerts.
  const mergedAlarms = new Map<string, number[]>()

  for (const r of reminders) {
    const d = r.data
    const fireAt = isoMs(d.fire_at)
    if (fireAt === null) continue
    const targetId = str(d.target_id)
    const task = targetId ? tasks.get(targetId) : undefined
    const hidden = (d.target_type === "note" && targetId !== null && lockedNotes.has(targetId)) || (d.target_type === "task" && inLockedNote(task))
    const summary = hidden ? "Reminder" : (str(d.title) ?? "Reminder")
    const stamp = isoMs(d.updated_at) ?? now
    const alarms = alarmsOf(d)
    const ruleText = str(d.recurrence_rule)
    const parsed = ruleText ? parseRule(ruleText) : null

    if (!parsed || !parsed.ok) {
      if (d.target_type === "task" && targetId && task && listedTask(task) && task.due_has_time === true && isoMs(task.due_at) === fireAt) {
        mergedAlarms.set(targetId, [...new Set([...(mergedAlarms.get(targetId) ?? []), ...alarms])].sort((a, b) => a - b).slice(0, 6))
        continue
      }
      add({ uid: uid(r.id), stamp, summary, start: `DTSTART:${formatUtc(fireAt)}`, end: REMINDER_LENGTH, alarms })
      continue
    }

    const tzRaw = str(d.timezone)
    const tz = tzRaw && validZone(tzRaw) ? tzRaw : userTz
    const plan = planRecurrence(parsed.value, fireAt, tz, now)
    if (plan.kind === "rrule") {
      zones.add(tz)
      if (plan.firstMs !== null) add({ uid: uid(r.id, "-first"), stamp, summary, start: `DTSTART:${formatUtc(plan.firstMs)}`, end: REMINDER_LENGTH, alarms })
      const local = localAt(zoneInfo(tz, now), plan.startMs)
      add({ uid: uid(r.id), stamp, summary, start: `DTSTART;TZID=${tz}:${formatLocal(local)}`, end: REMINDER_LENGTH, rrule: plan.rrule, alarms })
      continue
    }
    // Expand: list each occurrence in the window.
    const window = expandOccurrences(parsed.value, fireAt, zoneInfo(tz, now), now - EXPAND_PAST_DAYS * DAY, now + EXPAND_AHEAD_DAYS * DAY, MAX_EVENTS)
    for (const ms of window) add({ uid: uid(r.id, `-${formatUtc(ms)}`), stamp, summary, start: `DTSTART:${formatUtc(ms)}`, end: REMINDER_LENGTH, alarms })
  }

  for (const [id, t] of tasks) {
    if (!listedTask(t)) continue
    const due = isoMs(t.due_at)!
    const summary = inLockedNote(t) ? "Task" : (str(t.title) ?? "Untitled task")
    const stamp = isoMs(t.updated_at) ?? now
    if (t.due_has_time === true) {
      add({ uid: uid(id), stamp, summary, start: `DTSTART:${formatUtc(due)}`, end: REMINDER_LENGTH, alarms: mergedAlarms.get(id) })
    } else {
      // A date-only task is stored as local midnight in the user's time zone.
      const day = localAt(userZone, due)
      const next = new Date(Date.UTC(day.year, day.month - 1, day.day + 1))
      add({
        uid: uid(id),
        stamp,
        summary,
        start: `DTSTART;VALUE=DATE:${formatDate(day)}`,
        end: `DTEND;VALUE=DATE:${formatDate({ year: next.getUTCFullYear(), month: next.getUTCMonth() + 1, day: next.getUTCDate() })}`,
      })
    }
  }

  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Personal//Calendar feed//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "NAME:Personal",
    "X-WR-CALNAME:Personal",
    `X-WR-TIMEZONE:${userTz}`,
    "REFRESH-INTERVAL;VALUE=DURATION:PT1H",
    "X-PUBLISHED-TTL:PT1H",
  ]
  for (const tz of zones) lines.push(...zoneInfo(tz, now).vtimezone!)
  for (const e of events) lines.push(...eventLines(e))
  lines.push("END:VCALENDAR")
  return joinLines(lines)
}
