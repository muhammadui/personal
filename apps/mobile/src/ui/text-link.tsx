import { Pressable, Text, type TextStyle } from "react-native"
import { useTheme } from "../theme/use-theme"

type Props = { label: string; onPress: () => void; style?: TextStyle; disabled?: boolean }

/** An inline text button in the accent colour, with a 44px touch target. */
export function TextLink({ label, onPress, style, disabled = false }: Props) {
  const t = useTheme()
  return (
    <Pressable accessibilityRole="button" onPress={onPress} disabled={disabled} hitSlop={12} style={{ minHeight: 44, justifyContent: "center", opacity: disabled ? 0.4 : 1 }}>
      <Text style={[t.type.meta, { fontFamily: t.type.title1.fontFamily, color: t.color.textAccent }, style]}>{label}</Text>
    </Pressable>
  )
}
