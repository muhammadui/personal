import { Check, Delete } from "lucide-react-native"
import type { ReactNode } from "react"
import { Text, View } from "react-native"
import { useTheme } from "../theme/use-theme"
import { PressScale } from "./press-scale"

const KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9"]

/** Entered digits as 12px squares (`.pin-dots`). */
export function PinDots({ count, length }: { count: number; length: number }) {
  const t = useTheme()
  return (
    <View accessibilityRole="text" accessibilityLiveRegion="polite" accessibilityLabel={`${count} of ${length} digits entered`} style={{ flexDirection: "row", gap: 14, justifyContent: "center" }}>
      {Array.from({ length }, (_, i) => (
        <View
          key={i}
          style={{
            width: 12,
            height: 12,
            borderRadius: t.radius.xs,
            borderWidth: 1.5,
            borderColor: i < count ? t.color.ink : t.color.lineControl,
            backgroundColor: i < count ? t.color.ink : "transparent",
          }}
        />
      ))}
    </View>
  )
}

type Props = {
  value: string
  onChange: (value: string) => void
  /** Most digits accepted. */
  length: number
  disabled?: boolean
  onEnter?: (() => void) | undefined
  /** Shows a check key in the empty corner; used when the PIN length isn't known in advance. */
  submitLabel?: string
}

/** `.pin-key` grid (components.md "PIN pad"): 1–9, 0, Delete and an optional check key. 56px keys, radius-md, surface-sunken. */
export function PinPad({ value, onChange, length, disabled = false, onEnter, submitLabel }: Props) {
  const t = useTheme()
  const add = (d: string) => {
    if (!disabled && value.length < length) onChange(value + d)
  }
  const key = (label: string, onPress: () => void, child?: ReactNode, plain = false, off = disabled) => (
    <PressScale
      key={label}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: off }}
      disabled={off}
      onPress={onPress}
      scaleTo={0.95}
      style={{ flex: 1, height: 56, borderRadius: t.radius.md, backgroundColor: plain ? "transparent" : t.color.surfaceSunken, alignItems: "center", justifyContent: "center", opacity: off ? 0.4 : 1 }}
      pressedStyle={{ backgroundColor: t.color.line }}
    >
      {child ?? <Text style={{ fontFamily: t.type.title2.fontFamily, fontSize: 22, color: t.color.ink }}>{label}</Text>}
    </PressScale>
  )
  const rows = [KEYS.slice(0, 3), KEYS.slice(3, 6), KEYS.slice(6, 9)]
  return (
    <View style={{ gap: 12, width: "100%" }}>
      {rows.map((row) => (
        <View key={row.join("")} style={{ flexDirection: "row", gap: 12 }}>
          {row.map((d) => key(d, () => add(d)))}
        </View>
      ))}
      <View style={{ flexDirection: "row", gap: 12 }}>
        {submitLabel ? key(submitLabel, () => onEnter?.(), <Check size={24} strokeWidth={2} color={t.color.ink} />, true, disabled || !onEnter) : <View style={{ flex: 1 }} />}
        {key("0", () => add("0"))}
        {key("Delete", () => !disabled && onChange(value.slice(0, -1)), <Delete size={24} strokeWidth={2} color={t.color.ink} />, true)}
      </View>
    </View>
  )
}
