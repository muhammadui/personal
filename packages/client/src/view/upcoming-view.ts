import type { Stored } from "../data/db"
import { dateLabel, dayDiff } from "./format"
import { addDaysYmd, todayYmd, type Ymd } from "./local-date"

/** How many months the Upcoming month menu offers, starting with this one. */
export const UPCOMING_MONTHS = 6
const DAY_MS = 86_400_000

const daysBetween = (from: Ymd, to: Ymd) => Math.round((Date.UTC(to.year, to.month - 1, to.day) - Date.UTC(from.year, from.month - 1, from.day)) / DAY_MS)

export type UpcomingSection = { diff: number; label: string; tasks: Stored<"tasks">[] }
export type UpcomingView = {
  months: { year: number; month: number }[]
  shown: { year: number; month: number }
  /** Days from today of the strip's first day. */
  firstDiff: number
  /** The 7-day strip, with whether each day has tasks. */
  strip: { date: Ymd; diff: number; hasTasks: boolean }[]
  sections: UpcomingSection[]
}

/**
 * The Upcoming screen (PhoneUpcoming): a 7-day strip starting tomorrow (or on the 1st of a later
 * month), then open tasks grouped by day. `picked` (days from today) shows one day only.
 */
export function upcomingView(tasks: Stored<"tasks">[], now: Date, timeZone: string, monthOffset: number, picked: number | null): UpcomingView {
  const today = todayYmd(now, timeZone)
  const months = Array.from({ length: UPCOMING_MONTHS }, (_, i) => {
    const m = today.month - 1 + i
    return { year: today.year + Math.floor(m / 12), month: (m % 12) + 1 }
  })
  const shown = months[monthOffset] ?? months[0]!
  const firstDiff = monthOffset === 0 ? 1 : daysBetween(today, { year: shown.year, month: shown.month, day: 1 })
  const groups = new Map<number, Stored<"tasks">[]>()
  for (const t of tasks) {
    if (!t.due_at) continue
    const diff = dayDiff(new Date(t.due_at), now, timeZone)
    groups.set(diff, [...(groups.get(diff) ?? []), t])
  }
  const strip = Array.from({ length: 7 }, (_, i) => ({ date: addDaysYmd(today, firstDiff + i), diff: firstDiff + i, hasTasks: groups.has(firstDiff + i) }))
  const sections = [...groups.entries()]
    .filter(([diff]) => (picked === null ? diff >= firstDiff : diff === picked))
    .map(([diff, list]) => {
      const date = dateLabel(list[0]!.due_at!, now, timeZone)
      return { diff, label: diff === 1 ? `Tomorrow · ${date}` : date, tasks: list }
    })
  return { months, shown, firstDiff, strip, sections }
}
