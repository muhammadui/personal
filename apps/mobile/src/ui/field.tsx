import type { ReactNode } from "react"
import { Text, View } from "react-native"
import { useTheme } from "../theme/use-theme"

type Props = {
  label: string
  hint?: string | undefined
  error?: string | null | undefined
  /** Shown at the right of the label row, e.g. "Forgot password?". */
  aside?: ReactNode
  children: ReactNode
}

/** `.field`: a visible label above the control, then a hint or an error below. */
export function Field({ label, hint, error, aside, children }: Props) {
  const t = useTheme()
  return (
    <View style={{ gap: 6 }}>
      <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "baseline" }}>
        <Text style={[t.type.meta, { fontFamily: t.type.bodyStrong.fontFamily, color: t.color.inkSecondary }]}>{label}</Text>
        {aside}
      </View>
      {children}
      {error ? (
        <Text accessibilityRole="alert" style={[t.type.caption, { fontSize: 12, lineHeight: 16, color: t.color.danger }]}>
          {error}
        </Text>
      ) : hint ? (
        <Text style={[t.type.caption, { fontFamily: t.type.meta.fontFamily, fontSize: 12, lineHeight: 16, color: t.color.inkMuted }]}>{hint}</Text>
      ) : null}
    </View>
  )
}
