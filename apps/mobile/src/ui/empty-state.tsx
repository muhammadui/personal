import type { ReactNode } from "react"
import { Text, View } from "react-native"
import { useTheme } from "../theme/use-theme"
import { FadeIn } from "./fade-in"

type Props = {
  /** A 24px lucide icon in the tile's colour. */
  icon: (color: string) => ReactNode
  title: string
  children?: string
  action?: ReactNode
  tone?: "default" | "success"
}

/** States.dc.html empty state: a 56px tile, a title, one plain line, an optional action. */
export function EmptyState({ icon, title, children, action, tone = "default" }: Props) {
  const t = useTheme()
  const tile = tone === "success" ? { bg: t.color.successTint, ink: t.color.success } : { bg: t.color.surfaceSunken, ink: t.color.inkMuted }
  return (
    <FadeIn>
      <View style={{ alignItems: "center", gap: 10, paddingVertical: 40, paddingHorizontal: t.spacing.s4 }}>
        <View style={{ width: 56, height: 56, borderRadius: t.radius.lg, backgroundColor: tile.bg, alignItems: "center", justifyContent: "center" }}>{icon(tile.ink)}</View>
        <Text accessibilityRole="header" style={[t.type.title3, { color: t.color.ink, textAlign: "center" }]}>
          {title}
        </Text>
        {children ? <Text style={[t.type.meta, { color: t.color.inkMuted, textAlign: "center" }]}>{children}</Text> : null}
        {action ? <View style={{ marginTop: 4 }}>{action}</View> : null}
      </View>
    </FadeIn>
  )
}
