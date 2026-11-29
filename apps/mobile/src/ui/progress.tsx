import { View } from "react-native"
import { useTheme } from "../theme/use-theme"

/** `.progress-inverse` on the brand-blue Today card: a 6px track with a white fill. */
export function Progress({ value, label }: { value: number; label: string }) {
  const t = useTheme()
  const pct = Math.max(0, Math.min(1, value))
  return (
    <View
      accessibilityRole="progressbar"
      accessibilityLabel={label}
      accessibilityValue={{ min: 0, max: 100, now: Math.round(pct * 100) }}
      style={{ height: 6, borderRadius: t.radius.xs, backgroundColor: t.color.brandBlueHover, overflow: "hidden" }}
    >
      <View style={{ width: `${pct * 100}%`, height: "100%", borderRadius: t.radius.xs, backgroundColor: t.color.inkOnBrand }} />
    </View>
  )
}
