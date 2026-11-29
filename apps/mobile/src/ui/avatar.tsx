import { Text, View } from "react-native"
import { useTheme } from "../theme/use-theme"

/** `.avatar`: a brand-navy circle with up to two initials. */
export function Avatar({ name, size = 44 }: { name: string; size?: 32 | 36 | 40 | 44 }) {
  const t = useTheme()
  const initials =
    name
      .split(/[\s@.]+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0]!.toUpperCase())
      .join("") || "?"
  return (
    <View accessibilityElementsHidden importantForAccessibility="no" style={{ width: size, height: size, borderRadius: t.radius.full, backgroundColor: t.color.brandNavy, alignItems: "center", justifyContent: "center" }}>
      <Text style={{ fontFamily: t.type.title1.fontFamily, fontSize: 13, color: t.color.inkOnBrand }}>{initials}</Text>
    </View>
  )
}
