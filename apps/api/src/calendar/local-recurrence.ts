import type { DayCode, LocalDateTime, ParsedRule } from "@personal/core"
import { instantOf, localAt, type ZoneInfo } from "./zone"

/**
 * The same steps as `nextOccurrence` in packages/core/src/recurrence.ts, on wall-clock time
 * with plain arithmetic. `nextOccurrence` calls Intl several times per step (about 0.1 ms),
 * which the feed cannot afford for every occurrence it lists. Tests check both agree.
 */

const DAY = 86_400_000
const DAY_CODES: DayCode[] = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"]
const mondayFirst = (d: DayCode): number => (DAY_CODES.indexOf(d) + 6) % 7

const daysInMonth = (year: number, month: number): number => new Date(Date.UTC(year, month, 0)).getUTCDate()

const addDays = (l: LocalDateTime, n: number): LocalDateTime => {
  const d = new Date(Date.UTC(l.year, l.month - 1, l.day + n))
  return { ...l, year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() }
}

const addMonths = (l: LocalDateTime, n: number, anchorDay: number): LocalDateTime => {
  const total = l.year * 12 + (l.month - 1) + n
  const year = Math.floor(total / 12)
  const month = (total % 12) + 1
  return { ...l, year, month, day: Math.min(anchorDay, daysInMonth(year, month)) }
}

export const weekdayOf = (l: LocalDateTime): number => new Date(Date.UTC(l.year, l.month - 1, l.day)).getUTCDay()

export function nextLocal(rule: ParsedRule, l: LocalDateTime): LocalDateTime {
  const { freq, interval, byDay } = rule
  if (freq === "DAILY") return addDays(l, interval)
  if (freq === "MONTHLY") return addMonths(l, interval, l.day)
  if (freq === "YEARLY") return addMonths(l, 12 * interval, l.day)
  if (byDay.length === 0) return addDays(l, 7 * interval)
  const todayIdx = (weekdayOf(l) + 6) % 7
  const wanted = byDay.map(mondayFirst)
  const later = wanted.find((d) => d > todayIdx)
  return later !== undefined ? addDays(l, later - todayIdx) : addDays(l, 7 * interval - todayIdx + wanted[0]!)
}

const naiveMs = (l: LocalDateTime) => Date.UTC(l.year, l.month - 1, l.day, l.hour, l.minute)

/**
 * Occurrence instants between `from` and `until` (inclusive), starting at `fireAtMs`.
 * Daily and weekly series skip ahead in whole periods, so an old reminder costs no more.
 */
export function expandOccurrences(rule: ParsedRule, fireAtMs: number, zone: ZoneInfo, from: number, until: number, limit: number): number[] {
  const out: number[] = []
  if (fireAtMs > until) return out
  if (fireAtMs >= from) out.push(fireAtMs)
  const z = localAt(zone, fireAtMs)
  let l: LocalDateTime = { year: z.year, month: z.month, day: z.day, hour: z.hour, minute: z.minute }
  let first = true
  for (let guard = 0; guard < 5000 && out.length < limit; guard++) {
    l = nextLocal(rule, l)
    // After the first step a weekly series is on one of its days, so whole periods keep it in step.
    const period = rule.freq === "DAILY" ? rule.interval : rule.freq === "WEEKLY" && (!first || rule.byDay.length === 0) ? 7 * rule.interval : 0
    first = false
    const behind = from - DAY - naiveMs(l)
    if (period > 0 && behind > period * DAY) l = addDays(l, Math.floor(behind / (period * DAY)) * period)
    const naive = naiveMs(l)
    if (naive > until + DAY) break
    if (naive < from - DAY) continue
    const ms = instantOf(zone, l)
    if (ms > until) break
    if (ms >= from) out.push(ms)
  }
  return out
}
