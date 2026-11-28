import type { ReactNode } from "react"
import { Text, View } from "react-native"
import { useTheme } from "../theme/use-theme"

type Props = {
  tone: "info" | "success" | "warn" | "danger"
  children: ReactNode
  action?: ReactNode
  /** An 18px lucide icon in the banner's colour. */
  icon?: (color: string) => ReactNode
  /** Body weight 600 instead of 700 (PhoneTrash). */
  light?: boolean
}

/** `.banner`: radius-lg, 12/14 padding, 13/18 bold text, tinted by tone. */
export function Banner({ tone, children, action, icon, light = false }: Props) {
  const t = useTheme()
  const c = {
    info: { bg: t.color.tintBlue, ink: t.color.textAccent },
    success: { bg: t.color.successTint, ink: t.color.success },
    warn: { bg: t.color.warnTint, ink: t.color.warnInk },
    danger: { bg: t.color.dangerTint, ink: t.color.danger },
  }[tone]
  return (
    <View
      accessibilityRole={tone === "danger" ? "alert" : undefined}
      accessibilityLiveRegion={tone === "warn" ? "polite" : undefined}
      style={{ flexDirection: "row", alignItems: "center", gap: t.spacing.s3, paddingVertical: 12, paddingHorizontal: 14, borderRadius: t.radius.lg, backgroundColor: c.bg }}
    >
      {icon?.(c.ink)}
      <Text style={[t.type.meta, { flex: 1, fontFamily: light ? t.type.meta.fontFamily : t.type.bodyStrong.fontFamily, color: c.ink }]}>{children}</Text>
      {action}
    </View>
  )
}
