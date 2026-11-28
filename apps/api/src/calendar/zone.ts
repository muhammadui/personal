import { utcToZoned, type LocalDateTime, type ZonedDateTime } from "@personal/core"
import { formatLocal, formatOffset } from "./ics"

/**
 * Time-zone facts for the calendar feed, worked out once per zone and isolate from Intl (no tz
 * database in the bundle). Intl calls are slow (tens of microseconds each), and the Worker has
 * 10 ms of CPU per request, so the feed converts times with plain arithmetic from the zone's
 * offset changes instead of calling Intl for every record.
 *
 * VTIMEZONE: repeating reminders are written with TZID so 9 am stays 9 am across daylight
 * saving. A fixed-offset zone (e.g. Africa/Lagos) gets one STANDARD block. A zone with daylight
 * saving gets a yearly rule per change ("last Sunday in March at 01:00"), checked over two years.
 * When the changes do not follow such a rule, `vtimezone` is null and the caller lists the
 * occurrences one by one instead.
 */

const MINUTE = 60_000
const QUARTER_HOUR = 15 * MINUTE
const DAY_CODES = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"]

/** Offset from UTC in minutes at instant `t`, from Intl (slow). */
export function offsetMinutes(t: number, timeZone: string): number {
  const whole = Math.floor(t / MINUTE) * MINUTE
  const z = utcToZoned(new Date(whole), timeZone)
  return Math.round((Date.UTC(z.year, z.month - 1, z.day, z.hour, z.minute) - whole) / MINUTE)
}

type Transition = { at: number; from: number; to: number }

export type ZoneInfo = {
  timeZone: string
  /** Offset changes between `rangeStart` and `rangeEnd`, in order. */
  transitions: Transition[]
  /** Offset at `rangeStart`. */
  startOffset: number
  rangeStart: number
  rangeEnd: number
  vtimezone: string[] | null
}

function transitionsIn(year: number, timeZone: string): Transition[] {
  const out: Transition[] = []
  let prevT = Date.UTC(year, 0, 1)
  let prevOff = offsetMinutes(prevT, timeZone)
  for (let m = 1; m <= 12; m++) {
    const t = Date.UTC(year, m, 1)
    const off = offsetMinutes(t, timeZone)
    if (off !== prevOff) {
      // Bisect to the first quarter hour with the new offset (zones change on quarter hours).
      let lo = prevT
      let hi = t
      while (hi - lo > QUARTER_HOUR) {
        const mid = lo + Math.floor((hi - lo) / 2 / QUARTER_HOUR) * QUARTER_HOUR
        if (offsetMinutes(mid, timeZone) === prevOff) lo = mid
        else hi = mid
      }
      out.push({ at: hi, from: prevOff, to: offsetMinutes(hi, timeZone) })
    }
    prevT = t
    prevOff = off
  }
  return out
}

/** Wall-clock time just before the change, in the old offset (how VTIMEZONE writes DTSTART). */
function wallBefore(t: Transition) {
  const d = new Date(t.at + t.from * MINUTE)
  const local = { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate(), hour: d.getUTCHours(), minute: d.getUTCMinutes() }
  const daysInMonth = new Date(Date.UTC(local.year, local.month, 0)).getUTCDate()
  return { local, weekday: d.getUTCDay(), nth: Math.ceil(local.day / 7), last: local.day + 7 > daysInMonth }
}

function observance(ts: Transition[]): string[] | null {
  const parts = ts.map(wallBefore)
  const first = parts[0]!
  const same = parts.every((p) => p.local.month === first.local.month && p.weekday === first.weekday && p.local.hour === first.local.hour && p.local.minute === first.local.minute)
  if (!same || !ts.every((t) => t.from === ts[0]!.from && t.to === ts[0]!.to)) return null
  // "Last Sunday" rules are common, "4th Sunday" ones are not: prefer last when both fit.
  let byDay: string
  if (parts.every((p) => p.last)) byDay = `-1${DAY_CODES[first.weekday]}`
  else if (parts.every((p) => p.nth === first.nth) && first.nth <= 4) byDay = `${first.nth}${DAY_CODES[first.weekday]}`
  else return null
  const t = ts[0]!
  const kind = t.to > t.from ? "DAYLIGHT" : "STANDARD"
  return [
    `BEGIN:${kind}`,
    `TZOFFSETFROM:${formatOffset(t.from)}`,
    `TZOFFSETTO:${formatOffset(t.to)}`,
    `DTSTART:${formatLocal(first.local)}`,
    `RRULE:FREQ=YEARLY;BYMONTH=${first.local.month};BYDAY=${byDay}`,
    `END:${kind}`,
  ]
}

function build(timeZone: string, year: number): ZoneInfo {
  const years = [year, year + 1].map((y) => transitionsIn(y, timeZone))
  const rangeStart = Date.UTC(year, 0, 1)
  const startOffset = offsetMinutes(rangeStart, timeZone)
  const info = { timeZone, transitions: years.flat(), startOffset, rangeStart, rangeEnd: Date.UTC(year + 2, 0, 1) }
  const head = ["BEGIN:VTIMEZONE", `TZID:${timeZone}`]
  if (info.transitions.length === 0) {
    const off = formatOffset(startOffset)
    return { ...info, vtimezone: [...head, "BEGIN:STANDARD", `TZOFFSETFROM:${off}`, `TZOFFSETTO:${off}`, "DTSTART:19700101T000000", "END:STANDARD", "END:VTIMEZONE"] }
  }
  if (!years.every((ts) => ts.length === 2)) return { ...info, vtimezone: null }
  const lines = [...head]
  for (const i of [0, 1]) {
    const block = observance(years.map((y) => y[i]!))
    if (!block) return { ...info, vtimezone: null }
    lines.push(...block)
  }
  lines.push("END:VTIMEZONE")
  return { ...info, vtimezone: lines }
}

const cache = new Map<string, ZoneInfo>()

/** Facts for `timeZone` for the year of `now` and the next. Cached per isolate. */
export function zoneInfo(timeZone: string, now: number): ZoneInfo {
  const key = `${timeZone}|${new Date(now).getUTCFullYear()}`
  let info = cache.get(key)
  if (!info) {
    info = build(timeZone, new Date(now).getUTCFullYear())
    cache.set(key, info)
  }
  return info
}

export function vtimezone(timeZone: string, now: number): string[] | null {
  return zoneInfo(timeZone, now).vtimezone
}

/** Offset in minutes at instant `t`: arithmetic inside the known range, Intl outside it. */
export function offsetAt(info: ZoneInfo, t: number): number {
  if (t < info.rangeStart || t >= info.rangeEnd) return offsetMinutes(t, info.timeZone)
  let off = info.startOffset
  for (const tr of info.transitions) {
    if (tr.at > t) break
    off = tr.to
  }
  return off
}

/** Wall-clock date and time of instant `t` (same as utcToZoned, without Intl in range). */
export function localAt(info: ZoneInfo, t: number): ZonedDateTime {
  const d = new Date(t + offsetAt(info, t) * MINUTE)
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate(), hour: d.getUTCHours(), minute: d.getUTCMinutes(), weekday: d.getUTCDay() }
}

/** The instant of a wall-clock time. In a gap or overlap it may differ from zonedToUtc by the change. */
export function instantOf(info: ZoneInfo, l: LocalDateTime): number {
  const naive = Date.UTC(l.year, l.month - 1, l.day, l.hour, l.minute)
  const guess = naive - offsetAt(info, naive) * MINUTE
  return naive - offsetAt(info, guess) * MINUTE
}
