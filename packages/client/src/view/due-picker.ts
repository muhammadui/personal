import { clockLabel, dateLabel } from "./format"
import { addDaysYmd, fromUtcIso, todayYmd, weekdayOf, type Ymd } from "./local-date"
import type { ReminderChoice } from "./reminder-offset"

/**
 * Pure parts of the due date and reminder picker (PhoneDatePicker): the time chips, the quick
 * presets and the one-line summary. The web sheet and the phone sheet both use these.
 */
export type ClockTime = { hour: number; minute: number }

/** The fixed time chips: 9:00 am, 12:00 pm, 4:00 pm, 6:00 pm. */
export const TIME_CHOICES: ClockTime[] = [
  { hour: 9, minute: 0 },
  { hour: 12, minute: 0 },
  { hour: 16, minute: 0 },
  { hour: 18, minute: 0 },
]

/** "16:00" to { hour: 16, minute: 0 }. Anything else (or nothing) gives 9:00. */
export function parseClock(hhmm: string | null | undefined): ClockTime {
  const m = hhmm ? /^(\d{2}):(\d{2})$/.exec(hhmm) : null
  const hour = m ? Number(m[1]) : 9
  const minute = m ? Number(m[2]) : 0
  return hour < 24 && minute < 60 ? { hour, minute } : { hour: 9, minute: 0 }
}

/** { hour: 16, minute: 5 } to "16:05". */
export function formatClock24(t: ClockTime): string {
  return `${String(t.hour).padStart(2, "0")}:${String(t.minute).padStart(2, "0")}`
}

export type DuePreset = { id: "later" | "tomorrow" | "weekend" | "next"; label: string; date: Ymd; time: ClockTime }

/**
 * "Later today" (6 pm, only before 6 pm), "Tomorrow", "This weekend" (Saturday) and "Next week"
 * (Monday), the last three at the default reminder time from Settings.
 */
export function duePresets(now: Date, timeZone: string, defaultTime: ClockTime): DuePreset[] {
  const today = todayYmd(now, timeZone)
  const clock = fromUtcIso(now.toISOString(), timeZone).time
  const presets: DuePreset[] = []
  if (clock.hour < 18) presets.push({ id: "later", label: "Later today", date: today, time: { hour: 18, minute: 0 } })
  presets.push({ id: "tomorrow", label: "Tomorrow", date: addDaysYmd(today, 1), time: defaultTime })
  const toSat = (6 - weekdayOf(today) + 7) % 7 || 7
  presets.push({ id: "weekend", label: "This weekend", date: addDaysYmd(today, toSat), time: defaultTime })
  const toMon = (8 - weekdayOf(today)) % 7 || 7
  presets.push({ id: "next", label: "Next week", date: addDaysYmd(today, toMon), time: defaultTime })
  return presets
}

/** "Due Wed 4 Nov, 4:00 pm. Reminder 15 min before, on every device." and friends. */
export function dueSummary(opts: {
  mode: "task" | "reminder"
  dueAt: string | null
  time: ClockTime | null
  reminder: ReminderChoice
  now: Date
  timeZone: string
}): string {
  const { mode, dueAt, time, reminder, now, timeZone } = opts
  const when = dueAt ? `${dateLabel(dueAt, now, timeZone)}${time ? `, ${clockLabel(time.hour, time.minute)}` : ""}` : ""
  if (mode === "reminder") return dueAt ? `Reminds you ${when}, on every device.` : "Pick a day and a time."
  if (!dueAt) return "No due date."
  const effective: ReminderChoice = time ? reminder : "none"
  const tail =
    effective === "none"
      ? ""
      : effective === "at"
        ? " Reminder at that time, on every device."
        : ` Reminder ${effective === "15" ? "15 min" : "1 hour"} before, on every device.`
  return `Due ${when}.${tail}`
}
