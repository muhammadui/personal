import { compareYmd, daysInMonth, monthLabel, sameYmd, weekdayOf, type Ymd } from "@personal/client"
import { ChevronLeft, ChevronRight } from "lucide-react-native"
import { useState } from "react"
import { Pressable, Text, View } from "react-native"
import { useTheme } from "../theme/use-theme"
import { IconButton } from "./icon-button"

const DOW = ["M", "T", "W", "T", "F", "S", "S"]
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"]

/** PhoneDatePicker month grid, Monday first. Today is tinted; the chosen day is brand-blue. */
export function MonthCalendar({ value, today, onPick }: { value: Ymd | null; today: Ymd; onPick: (d: Ymd) => void }) {
  const t = useTheme()
  const start = value ?? today
  const [view, setView] = useState({ year: start.year, month: start.month })
  const lead = (weekdayOf({ ...view, day: 1 }) + 6) % 7
  const count = daysInMonth(view.year, view.month)
  const shift = (delta: number) =>
    setView((v) => {
      const m = v.month - 1 + delta
      return { year: v.year + Math.floor(m / 12), month: (((m % 12) + 12) % 12) + 1 }
    })
  const cells: (Ymd | null)[] = [...Array.from({ length: lead }, () => null), ...Array.from({ length: count }, (_, i) => ({ ...view, day: i + 1 }))]
  while (cells.length % 7) cells.push(null)
  const weeks = Array.from({ length: cells.length / 7 }, (_, i) => cells.slice(i * 7, i * 7 + 7))

  return (
    <View style={{ gap: 8 }}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
        <Text style={[t.type.bodyStrong, { color: t.color.ink }]}>{monthLabel(view.year, view.month)}</Text>
        <View style={{ flexDirection: "row", gap: 4 }}>
          <IconButton plain label="Previous month" onPress={() => shift(-1)} icon={(c) => <ChevronLeft size={20} strokeWidth={2} color={c} />} />
          <IconButton plain label="Next month" onPress={() => shift(1)} icon={(c) => <ChevronRight size={20} strokeWidth={2} color={c} />} />
        </View>
      </View>
      <View style={{ flexDirection: "row" }}>
        {DOW.map((d, i) => (
          <Text key={i} style={[t.type.caption, { flex: 1, textAlign: "center", color: t.color.inkMuted }]}>
            {d}
          </Text>
        ))}
      </View>
      {weeks.map((week, w) => (
        <View key={w} style={{ flexDirection: "row", gap: 2 }}>
          {week.map((d, i) => {
            if (!d) return <View key={i} style={{ flex: 1, height: 40 }} />
            const on = sameYmd(d, value)
            const isToday = sameYmd(d, today)
            const past = compareYmd(d, today) < 0
            return (
              <Pressable
                key={i}
                accessibilityRole="button"
                accessibilityLabel={`${MONTHS[d.month - 1]} ${d.day}`}
                accessibilityState={{ selected: on }}
                onPress={() => onPick(d)}
                style={{ flex: 1, height: 40, borderRadius: t.radius.md, alignItems: "center", justifyContent: "center", backgroundColor: on ? t.color.brandBlue : isToday ? t.color.tintBlue : "transparent" }}
              >
                <Text
                  style={{
                    fontFamily: on || isToday ? t.type.title1.fontFamily : t.type.meta.fontFamily,
                    fontSize: 14,
                    color: on ? t.color.inkOnBrand : isToday ? t.color.textAccent : past ? t.color.inkFaint : t.color.ink,
                  }}
                >
                  {d.day}
                </Text>
              </Pressable>
            )
          })}
        </View>
      ))}
    </View>
  )
}
