import { ChevronRight } from "lucide-react-native"
import type { ReactNode } from "react"
import { Pressable, Text, View, type StyleProp, type ViewStyle } from "react-native"
import { useTheme } from "../theme/use-theme"

type Props = {
  label: string
  onPress: () => void
  /** A 20px lucide icon at the left, drawn in ink-muted. */
  icon?: (color: string) => ReactNode
  /** Plain text or an element at the right (a badge, a list dot and name). */
  value?: ReactNode
  /** Spoken value when `value` is an element. */
  valueLabel?: string
  chevron?: boolean
  /** Label in the accent colour (a selected option). */
  accent?: boolean
  danger?: boolean
  minHeight?: number
  style?: StyleProp<ViewStyle>
  testID?: string
}

/** A `.task`-styled settings row: icon, label, value, chevron; 52px. */
export function RowButton({ label, onPress, icon, value, valueLabel, chevron = true, accent = false, danger = false, minHeight = 52, style, testID }: Props) {
  const t = useTheme()
  const spokenValue = typeof value === "string" ? value : valueLabel
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={spokenValue ? `${label}, ${spokenValue}` : label}
      onPress={onPress}
      testID={testID}
      style={({ pressed }) => [
        { minHeight, flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 8, paddingHorizontal: 12, backgroundColor: pressed ? t.color.surfaceSunken : "transparent" },
        style,
      ]}
    >
      {icon ? icon(danger ? t.color.danger : t.color.inkMuted) : null}
      <Text style={[t.type.bodyStrong, { flex: 1, fontFamily: t.type.meta.fontFamily, color: danger ? t.color.danger : accent ? t.color.textAccent : t.color.ink }]}>{label}</Text>
      {typeof value === "string" ? <Text style={[t.type.meta, { color: t.color.inkSecondary }]}>{value}</Text> : value ? <View>{value}</View> : null}
      {chevron ? <ChevronRight size={18} strokeWidth={2} color={t.color.inkFaint} /> : null}
    </Pressable>
  )
}
