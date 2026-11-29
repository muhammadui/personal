import { dateLabel, longDateLabel, monthLabel, todayYmd, toUtcIso, upcomingTasks, upcomingView, weekdayOf } from "@personal/client"
import { CalendarDays, Check, ChevronDown } from "lucide-react-native"
import { useState } from "react"
import { Pressable, Text, View } from "react-native"
import { useNow, useTimeZone } from "../data/screen-hooks"
import { useLiveQuery } from "../data/use-live-query"
import { useSession } from "../session/session-provider"
import { TaskList } from "../tasks/task-list"
import { useTheme } from "../theme/use-theme"
import { Button } from "../ui/button"
import { EmptyState } from "../ui/empty-state"
import { FadeIn } from "../ui/fade-in"
import { List } from "../ui/list"
import { RowButton } from "../ui/row-button"
import { Screen } from "../ui/screen"
import { SectionLabel } from "../ui/section-label"
import { Sheet } from "../ui/sheet"

const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]

/** PhoneUpcoming: a 7-day strip, then open tasks grouped by day, from the shared upcoming view. */
export function UpcomingScreen() {
  const t = useTheme()
  const { store } = useSession()
  const timeZone = useTimeZone()
  const now = useNow()
  const dayKey = longDateLabel(now, timeZone)
  const [picked, setPicked] = useState<number | null>(null)
  const [monthOffset, setMonthOffset] = useState(0)
  const [choosingMonth, setChoosingMonth] = useState(false)
  const tasks = useLiveQuery(() => upcomingTasks(store.db, new Date(), timeZone), [store, timeZone, dayKey], null)
  const today = todayYmd(now, timeZone)
  const { months, shown, strip, sections } = upcomingView(tasks ?? [], now, timeZone, monthOffset, picked)

  return (
    <Screen tabs testID="upcoming-screen">
      <FadeIn>
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
          <Text accessibilityRole="header" style={[t.type.title1, { color: t.color.ink }]}>
            Upcoming
          </Text>
          <Button
            label={monthLabel(shown.year, shown.month).replace(` ${today.year}`, "")}
            accessibilityLabel={`Month: ${monthLabel(shown.year, shown.month)}. Choose a month`}
            variant="secondary"
            size="sm"
            onPress={() => setChoosingMonth(true)}
            icon={(c) => <ChevronDown size={16} strokeWidth={2} color={c} />}
            style={{ flexDirection: "row-reverse" }}
          />
        </View>
      </FadeIn>
      <FadeIn index={1}>
        <View style={{ flexDirection: "row", gap: 6 }}>
          {strip.map(({ date, diff, hasTasks }) => {
            const on = picked === diff
            return (
              <Pressable
                key={diff}
                accessibilityRole="button"
                accessibilityLabel={dateLabel(toUtcIso(date, { hour: 12, minute: 0 }, timeZone), now, timeZone)}
                accessibilityState={{ selected: on }}
                onPress={() => setPicked(on ? null : diff)}
                style={{
                  flex: 1,
                  height: 64,
                  borderWidth: on ? 0 : 1,
                  borderColor: t.color.line,
                  borderRadius: t.radius.md,
                  backgroundColor: on ? t.color.brandBlue : t.color.surface,
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 2,
                }}
              >
                <Text style={[t.type.caption, { color: on ? t.color.brandLavender : t.color.inkMuted }]}>{DOW[weekdayOf(date)]}</Text>
                <Text style={{ fontFamily: t.type.title1.fontFamily, fontSize: 17, lineHeight: 20, color: on ? t.color.inkOnBrand : t.color.ink }}>{date.day}</Text>
                <View style={{ width: 4, height: 4, borderRadius: 1, backgroundColor: hasTasks ? (on ? t.color.inkOnBrand : t.color.brandBlue) : "transparent" }} />
              </Pressable>
            )
          })}
        </View>
      </FadeIn>
      {tasks && sections.length === 0 ? (
        <EmptyState icon={(c) => <CalendarDays size={24} strokeWidth={2} color={c} />} title={picked === null ? "Nothing coming up" : "Nothing that day"}>
          {picked === null ? "Tasks with a date after today show up here." : "Pick another day, or tap it again to see everything."}
        </EmptyState>
      ) : null}
      {sections.map(({ diff, label, tasks: list }, i) => (
        <FadeIn key={diff} index={i + 2}>
          <View style={{ gap: 8 }}>
            <SectionLabel>{label}</SectionLabel>
            <TaskList tasks={list} now={now} timeZone={timeZone} showList />
          </View>
        </FadeIn>
      ))}
      <Sheet open={choosingMonth} onClose={() => setChoosingMonth(false)} label="Choose a month">
        <Text accessibilityRole="header" style={[t.type.title3, { color: t.color.ink }]}>
          Choose a month
        </Text>
        <List>
          {months.map((m, i) => (
            <RowButton
              key={`${m.year}-${m.month}`}
              label={monthLabel(m.year, m.month)}
              chevron={false}
              accent={i === monthOffset}
              valueLabel={i === monthOffset ? "Selected" : undefined}
              value={i === monthOffset ? <Check size={18} strokeWidth={2} color={t.color.textAccent} /> : undefined}
              onPress={() => {
                setMonthOffset(i)
                setPicked(null)
                setChoosingMonth(false)
              }}
            />
          ))}
        </List>
      </Sheet>
    </Screen>
  )
}
