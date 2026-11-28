import { Text } from "react-native"
import { useTheme } from "../theme/use-theme"

/** `.t-label`: uppercase 12px label above a section; warn for Overdue. */
export function SectionLabel({ children, warn = false }: { children: string; warn?: boolean }) {
  const t = useTheme()
  return (
    <Text accessibilityRole="header" style={[t.type.label, { textTransform: "uppercase", color: warn ? t.color.warn : t.color.inkMuted }]}>
      {children}
    </Text>
  )
}
