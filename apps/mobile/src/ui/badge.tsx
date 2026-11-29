import { Text, View } from "react-native"
import { useTheme } from "../theme/use-theme"

/** `.badge`: 20px, radius-sm, 11px/800 with letter spacing. */
export function Badge({ tone, children }: { tone: "warn" | "accent" | "success"; children: string }) {
  const t = useTheme()
  const c = { warn: [t.color.warnTint, t.color.warnInk], accent: [t.color.tintBlue, t.color.textAccent], success: [t.color.successTint, t.color.success] }[tone]
  return (
    <View style={{ height: 20, paddingHorizontal: 6, borderRadius: t.radius.sm, backgroundColor: c[0], justifyContent: "center", alignSelf: "flex-start" }}>
      <Text style={{ fontFamily: t.type.title1.fontFamily, fontSize: 11, lineHeight: 14, letterSpacing: 0.33, color: c[1] }}>{children}</Text>
    </View>
  )
}
