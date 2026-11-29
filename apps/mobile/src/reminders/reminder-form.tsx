import {
  CUSTOM_MAX,
  EARLY_PRESETS,
  NAG_COUNTS,
  NAG_EVERY,
  TITLE_MISSING,
  alertSummary,
  dateLabel,
  draftAlertsBefore,
  draftFireAt,
  draftProblem,
  formatClock24,
  inputToYmd,
  parseClock,
  repeatShort,
  todayYmd,
  toUtcIso,
  ymdToInput,
  type ReminderDraft,
} from "@personal/client"
import { BellRing, CalendarDays, Repeat } from "lucide-react-native"
import { useState } from "react"
import { Pressable, Text, TextInput, View } from "react-native"
import { RepeatSheet } from "../pickers/repeat-sheet"
import { TimeField } from "../pickers/time-field"
import { useTheme } from "../theme/use-theme"
import { Button } from "../ui/button"
import { Chip } from "../ui/chip"
import { FadeIn } from "../ui/fade-in"
import { Field } from "../ui/field"
import { List } from "../ui/list"
import { MonthCalendar } from "../ui/month-calendar"
import { RowButton } from "../ui/row-button"
import { SectionLabel } from "../ui/section-label"
import { Sheet } from "../ui/sheet"
import { Switch } from "../ui/switch"
import { TextField } from "../ui/text-field"
import { useFocusOnOpen } from "../ui/use-focus-on-open"

type Props = {
  value: ReminderDraft
  onChange: (next: ReminderDraft) => void
  timeZone: string
  now: Date
  autoFocus?: boolean
}

const withValue = (options: number[], v: number) => (options.includes(v) ? options : [...options, v].sort((a, b) => a - b))

/**
 * The standalone reminder fields (quick add and the edit sheet), with the web's rules from the
 * shared reminder draft: early alerts, "Remind again until I tap Done", repeat, and no time in the past.
 */
export function ReminderForm({ value: d, onChange, timeZone, now, autoFocus = false }: Props) {
  const t = useTheme()
  const [picker, setPicker] = useState<null | "repeat" | "day" | "every" | "count">(null)
  const set = (patch: Partial<ReminderDraft>) => onChange({ ...d, ...patch })
  const titleRef = useFocusOnOpen(autoFocus)
  const problem = draftProblem(d, now, timeZone)
  const timeProblem = problem && problem !== TITLE_MISSING ? problem : null
  const fireAt = timeProblem ? null : draftFireAt(d, timeZone)
  const summary = fireAt ? alertSummary(fireAt, draftAlertsBefore(d), d.nag ? d.nagEvery : null, d.nag ? d.nagCount : null, timeZone) : null
  const day = inputToYmd(d.date)
  const dayText = day ? dateLabel(toUtcIso(day, { hour: 12, minute: 0 }, timeZone), now, timeZone) : "Pick a day"
  const time = /^\d{2}:\d{2}$/.test(d.time) ? parseClock(d.time) : null

  return (
    <>
      <TextInput
        ref={titleRef}
        testID="reminder-title"
        accessibilityLabel="What should I remind you about?"
        multiline
        maxLength={500}
        value={d.title}
        onChangeText={(title) => set({ title })}
        placeholder="What should I remind you about?"
        placeholderTextColor={t.color.inkFaint}
      cursorColor={t.color.brandBlue}
      selectionColor={t.color.brandBlue}
        style={{ fontFamily: t.type.title3.fontFamily, fontSize: 22, lineHeight: 32, minHeight: 64, color: t.color.ink, padding: 0, textAlignVertical: "top" }}
      />
      <Field label="Details (optional)">
        <TextField accessibilityLabel="Details (optional)" multiline maxLength={2000} value={d.body} onChangeText={(body) => set({ body })} style={{ height: undefined, minHeight: 72, paddingTop: 12, paddingBottom: 12, textAlignVertical: "top" }} />
      </Field>
      <View style={{ gap: 8 }}>
        <View style={{ flexDirection: "row", gap: 10 }}>
          <View style={{ flex: 1 }}>
            <Field label="Day">
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Day, ${dayText}. Change`}
                testID="reminder-day"
                onPress={() => setPicker("day")}
                style={{ height: 48, paddingHorizontal: 14, flexDirection: "row", alignItems: "center", gap: 8, borderWidth: 1, borderColor: t.color.lineControl, borderRadius: t.radius.md, backgroundColor: t.color.surface }}
              >
                <CalendarDays size={18} strokeWidth={2} color={t.color.inkMuted} />
                <Text numberOfLines={1} style={[t.type.body, { color: t.color.ink }]}>
                  {dayText}
                </Text>
              </Pressable>
            </Field>
          </View>
          <View style={{ flex: 1 }}>
            <Field label="Time">
              <TimeField label="Time" testID="reminder-time" value={time} onChange={(x) => set({ time: formatClock24(x) })} />
            </Field>
          </View>
        </View>
        <View accessibilityLiveRegion="polite" style={{ flexDirection: "row", alignItems: "flex-start", gap: 6 }}>
          <BellRing size={16} strokeWidth={2} color={timeProblem ? t.color.warn : t.color.inkMuted} style={{ marginTop: 1 }} />
          <Text testID="reminder-summary" style={[t.type.meta, { flex: 1, color: timeProblem ? t.color.warn : t.color.inkMuted }]}>
            {timeProblem ?? summary}
          </Text>
        </View>
      </View>
      <View style={{ gap: 10 }}>
        <SectionLabel>Early alerts</SectionLabel>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          {EARLY_PRESETS.map((p) => {
            const on = d.before.includes(p.minutes)
            return <Chip key={p.minutes} label={p.label} accessibilityLabel={`${p.label} before`} on={on} onPress={() => set({ before: on ? d.before.filter((m) => m !== p.minutes) : [...d.before, p.minutes] })} />
          })}
          <Chip label="Custom" on={d.custom !== null} onPress={() => set({ custom: d.custom === null ? "" : null })} />
        </View>
        {d.custom !== null ? (
          <FadeIn>
            <Field label="Minutes before" hint={`1 to ${CUSTOM_MAX} minutes.`}>
              <TextField accessibilityLabel="Minutes before" keyboardType="number-pad" placeholder="45" maxLength={5} value={d.custom} onChangeText={(custom) => set({ custom })} />
            </Field>
          </FadeIn>
        ) : null}
      </View>
      <List>
        <View style={{ minHeight: 52, flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 12 }}>
          <Text style={[t.type.bodyStrong, { flex: 1, fontFamily: t.type.meta.fontFamily, color: t.color.ink }]}>Remind again until I tap Done</Text>
          <Switch label="Remind again until I tap Done" testID="nag-switch" checked={d.nag} onChange={(nag) => set({ nag })} />
        </View>
        {d.nag ? (
          <View style={{ minHeight: 52, flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 8, paddingHorizontal: 12, paddingVertical: 8 }}>
            <Text style={[t.type.meta, { color: t.color.inkMuted }]}>Every</Text>
            <Button label={`${d.nagEvery} min`} accessibilityLabel={`Every ${d.nagEvery} minutes. Change`} variant="secondary" size="sm" onPress={() => setPicker("every")} />
            <Button label={`${d.nagCount} more ${d.nagCount === 1 ? "time" : "times"}`} accessibilityLabel={`${d.nagCount} more times. Change`} variant="secondary" size="sm" onPress={() => setPicker("count")} />
          </View>
        ) : null}
        <RowButton icon={(c) => <Repeat size={20} strokeWidth={2} color={c} />} label="Repeat" value={repeatShort(d.rule)} onPress={() => setPicker("repeat")} />
      </List>
      {picker === "repeat" ? <RepeatSheet open onClose={() => setPicker(null)} rule={d.rule} dueDay={day?.day ?? null} onChange={(rule) => set({ rule })} /> : null}
      {picker === "day" ? (
        <Sheet open onClose={() => setPicker(null)} label="Day">
          <Text accessibilityRole="header" style={[t.type.title3, { color: t.color.ink }]}>
            Day
          </Text>
          <MonthCalendar
            value={day}
            today={todayYmd(now, timeZone)}
            onPick={(picked) => {
              set({ date: ymdToInput(picked) })
              setPicker(null)
            }}
          />
        </Sheet>
      ) : null}
      {picker === "every" || picker === "count" ? (
        <Sheet open onClose={() => setPicker(null)} label={picker === "every" ? "Every" : "How many more times"}>
          <Text accessibilityRole="header" style={[t.type.title3, { color: t.color.ink }]}>
            {picker === "every" ? "Remind again every" : "How many more times"}
          </Text>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            {(picker === "every" ? withValue(NAG_EVERY, d.nagEvery) : withValue(NAG_COUNTS, d.nagCount)).map((n) => (
              <Chip
                key={n}
                label={picker === "every" ? `${n} min` : String(n)}
                on={picker === "every" ? d.nagEvery === n : d.nagCount === n}
                onPress={() => {
                  set(picker === "every" ? { nagEvery: n } : { nagCount: n })
                  setPicker(null)
                }}
              />
            ))}
          </View>
        </Sheet>
      ) : null}
    </>
  )
}
