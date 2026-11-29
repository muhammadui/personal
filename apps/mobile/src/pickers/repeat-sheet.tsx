import { describeRule } from "@personal/core"
import { DAY_CODES, DAY_NAMES, REPEAT_MODES, repeatModeOf, ruleFor, type RepeatMode } from "@personal/client"
import { Check, Info } from "lucide-react-native"
import { useState } from "react"
import { Pressable, Text, View } from "react-native"
import { useTheme } from "../theme/use-theme"
import { Banner } from "../ui/banner"
import { Button } from "../ui/button"
import { Chip } from "../ui/chip"
import { FadeIn } from "../ui/fade-in"
import { List } from "../ui/list"
import { SectionLabel } from "../ui/section-label"
import { Sheet } from "../ui/sheet"

const ordinal = (n: number) => {
  const s = n % 100 >= 11 && n % 100 <= 13 ? "th" : (({ 1: "st", 2: "nd", 3: "rd" } as Record<number, string>)[n % 10] ?? "th")
  return `${n}${s}`
}

type Props = { open: boolean; onClose: () => void; rule: string | null; dueDay: number | null; onChange: (rule: string | null) => void }

/** PhoneRepeat: options with a tick, weekday chips for Weekly, and a plain summary. Saves on each change. */
export function RepeatSheet({ open, onClose, rule, dueDay, onChange }: Props) {
  const t = useTheme()
  const current = repeatModeOf(rule)
  const [days, setDays] = useState<string[]>(current.days)
  const pick = (mode: RepeatMode, nextDays = days) => onChange(ruleFor(mode, nextDays))
  const chosen = DAY_CODES.flatMap((d, i) => (days.includes(d) ? [DAY_NAMES[i]] : []))
  const summary =
    current.mode === "weekly"
      ? `Every ${chosen.join(", ") || "week"}. The next one appears when you tick this one.`
      : current.mode === "custom" && rule
        ? `${describeRule(rule)}.`
        : {
            never: "Happens once.",
            daily: "Every day at the same time.",
            weekdays: "Monday to Friday.",
            weekly: "",
            monthly: dueDay ? `Every month on the ${ordinal(dueDay)}.` : "Every month.",
            yearly: "Every year on the same date.",
            custom: "",
          }[current.mode]

  return (
    <Sheet open={open} onClose={onClose} label="Repeat">
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
        <Text accessibilityRole="header" style={[t.type.title3, { color: t.color.ink }]}>
          Repeat
        </Text>
        <Button label="Done" variant="ghost" size="sm" onPress={onClose} />
      </View>
      <List>
        {REPEAT_MODES.map((o) => {
          const on = current.mode === o.value
          return (
            <Pressable
              key={o.value}
              accessibilityRole="radio"
              accessibilityLabel={o.label}
              accessibilityState={{ checked: on }}
              onPress={() => pick(o.value)}
              style={({ pressed }) => ({ minHeight: 50, flexDirection: "row", alignItems: "center", paddingHorizontal: 12, backgroundColor: pressed ? t.color.surfaceSunken : "transparent" })}
            >
              <Text style={[t.type.bodyStrong, { flex: 1, fontFamily: t.type.meta.fontFamily, color: t.color.ink }]}>{o.label}</Text>
              {on ? <Check size={20} strokeWidth={2} color={t.color.textAccent} /> : null}
            </Pressable>
          )
        })}
      </List>
      {current.mode === "weekly" ? (
        <FadeIn>
          <View style={{ gap: 8 }}>
            <SectionLabel>On these days</SectionLabel>
            <View style={{ flexDirection: "row", gap: 6 }}>
              {DAY_CODES.map((d, i) => (
                <Chip
                  key={d}
                  label={DAY_NAMES[i]!.slice(0, 2)}
                  accessibilityLabel={DAY_NAMES[i]}
                  on={days.includes(d)}
                  style={{ flex: 1, height: 40, paddingHorizontal: 0 }}
                  onPress={() => {
                    const next = days.includes(d) ? days.filter((x) => x !== d) : [...days, d]
                    setDays(next)
                    pick("weekly", next)
                  }}
                />
              ))}
            </View>
          </View>
        </FadeIn>
      ) : null}
      <Banner tone="info" icon={(c) => <Info size={18} strokeWidth={2} color={c} />}>
        {summary}
      </Banner>
    </Sheet>
  )
}
