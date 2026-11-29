import {
  clockLabel,
  duePresets,
  dueSummary,
  fromUtcIso,
  parseClock,
  TIME_CHOICES,
  todayYmd,
  toUtcIso,
  type ClockTime,
  type DueValue,
  type ReminderChoice,
  type Ymd,
} from "@personal/client"
import { Info } from "lucide-react-native"
import { useState } from "react"
import { Text, View } from "react-native"
import { useSettings } from "../data/screen-hooks"
import { useTheme } from "../theme/use-theme"
import { Banner } from "../ui/banner"
import { Button } from "../ui/button"
import { Chip } from "../ui/chip"
import { MonthCalendar } from "../ui/month-calendar"
import { SectionLabel } from "../ui/section-label"
import { Sheet } from "../ui/sheet"
import { TimeField } from "./time-field"

type Props = {
  open: boolean
  onClose: () => void
  timeZone: string
  initial: DueValue
  onSave: (value: DueValue) => void
  /** "reminder": a note's reminder (web DueSheet mode="reminder"): always a time, no due-only dates, no "remind me" choices. */
  mode?: "task" | "reminder"
}

/** PhoneDatePicker for a task (presets, month grid, time chips, reminder chips, a plain summary and Save), or for a note's reminder. */
export function DueSheet({ open, onClose, timeZone, initial, onSave, mode = "task" }: Props) {
  const t = useTheme()
  const { settings } = useSettings()
  /** Settings → Default reminder time: used whenever a picked date needs a time. */
  const dflt = parseClock(settings?.default_reminder_time)
  const now = new Date()
  const today = todayYmd(now, timeZone)
  const start = initial.dueAt ? fromUtcIso(initial.dueAt, timeZone) : null
  const reminderOnly = mode === "reminder"
  const [date, setDate] = useState<Ymd | null>(start?.date ?? (reminderOnly ? today : null))
  const [time, setTime] = useState<ClockTime | null>(start && (initial.hasTime || reminderOnly) ? start.time : reminderOnly ? dflt : null)
  const [custom, setCustom] = useState(false)
  const [reminder, setReminder] = useState<ReminderChoice>(initial.reminder)
  const [preset, setPreset] = useState<string | null>(null)

  const presets = duePresets(now, timeZone, dflt)
  const dueAt = date ? toUtcIso(date, time, timeZone) : null
  const effective: ReminderChoice = reminderOnly ? "at" : !dueAt || !time ? "none" : reminder
  const isPresetTime = (x: ClockTime) => !custom && time !== null && time.hour === x.hour && time.minute === x.minute
  const summary = dueSummary({ mode, dueAt, time, reminder: effective, now, timeZone })

  return (
    <Sheet open={open} onClose={onClose} label={reminderOnly ? "Remind me" : "Due and reminder"} testID="due-sheet">
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
        <Text accessibilityRole="header" style={[t.type.title3, { color: t.color.ink }]}>
          {reminderOnly ? "Remind me" : "Due and reminder"}
        </Text>
        <Button
          label="Clear"
          variant="ghost"
          size="sm"
          onPress={() => {
            onSave({ dueAt: null, hasTime: false, reminder: "none" })
            onClose()
          }}
        />
      </View>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        {presets.map((p) => (
          <Chip
            key={p.id}
            label={p.label}
            on={preset === p.id}
            onPress={() => {
              setPreset(p.id)
              setDate(p.date)
              setTime(p.time)
              setCustom(false)
            }}
          />
        ))}
      </View>
      <MonthCalendar
        value={date}
        today={today}
        onPick={(d) => {
          setPreset(null)
          setDate(d)
        }}
      />
      <View style={{ gap: 8 }}>
        <SectionLabel>Time</SectionLabel>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          {reminderOnly ? null : (
          <Chip
            label="No time"
            on={time === null}
            onPress={() => {
              setTime(null)
              setCustom(false)
              setPreset(null)
            }}
          />
          )}
          {TIME_CHOICES.map((x) => (
            <Chip
              key={x.hour}
              label={clockLabel(x.hour, x.minute)}
              on={isPresetTime(x)}
              onPress={() => {
                setTime(x)
                setCustom(false)
                setPreset(null)
                if (!date) setDate(today)
              }}
            />
          ))}
          <Chip
            label="Custom"
            on={custom}
            onPress={() => {
              setCustom(true)
              setPreset(null)
              if (!time) setTime(dflt)
              if (!date) setDate(today)
            }}
          />
        </View>
        {custom ? <TimeField label="Time" testID="due-custom-time" value={time} onChange={setTime} /> : null}
      </View>
      {!reminderOnly && time && dueAt ? (
        <View style={{ gap: 8 }}>
          <SectionLabel>Remind me</SectionLabel>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            <Chip label="None" on={reminder === "none"} onPress={() => setReminder("none")} />
            <Chip label={`At ${clockLabel(time.hour, time.minute)}`} on={reminder === "at"} onPress={() => setReminder("at")} />
            <Chip label="15 min before" on={reminder === "15"} onPress={() => setReminder("15")} />
            <Chip label="1 hour before" on={reminder === "60"} onPress={() => setReminder("60")} />
          </View>
        </View>
      ) : null}
      <Banner tone="info" icon={(c) => <Info size={18} strokeWidth={2} color={c} />}>
        {summary}
      </Banner>
      <Button
        label="Save"
        testID="due-save"
        size="xl"
        disabled={reminderOnly && (!dueAt || !time)}
        onPress={() => {
          onSave({ dueAt, hasTime: reminderOnly || time !== null, reminder: effective })
          onClose()
        }}
      />
    </Sheet>
  )
}
