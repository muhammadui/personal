import { ActivityIndicator, Pressable, Text, type StyleProp, type ViewStyle } from "react-native"
import { useTheme } from "../theme/use-theme"

type Props = {
  label: string
  onPress: () => void
  variant?: "primary" | "secondary" | "ghost"
  /** md 40, lg 48, xl 52 (components.md). */
  size?: "md" | "lg" | "xl"
  busy?: boolean
  disabled?: boolean
  style?: StyleProp<ViewStyle>
  testID?: string
}

const HEIGHT = { md: 40, lg: 48, xl: 52 } as const

/** `.btn` from the design kit. One primary per screen. Disabled is 40% opacity. */
export function Button({ label, onPress, variant = "primary", size = "md", busy = false, disabled = false, style, testID }: Props) {
  const t = useTheme()
  const off = disabled || busy
  const colors = {
    primary: { bg: t.color.brandBlue, pressed: t.color.brandBlueHover, ink: t.color.inkOnBrand, border: t.color.brandBlue },
    secondary: { bg: t.color.surface, pressed: t.color.surfaceSunken, ink: t.color.ink, border: t.color.line },
    ghost: { bg: "transparent", pressed: t.color.surfaceSunken, ink: t.color.textAccent, border: "transparent" },
  }[variant]
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: off, busy }}
      disabled={off}
      onPress={onPress}
      testID={testID}
      style={({ pressed }) => [
        {
          height: HEIGHT[size],
          minHeight: 44,
          paddingHorizontal: size === "xl" ? t.spacing.s6 : size === "lg" ? t.spacing.s5 : t.spacing.s4,
          borderRadius: t.radius.md,
          borderWidth: 1,
          borderColor: colors.border,
          backgroundColor: pressed ? colors.pressed : colors.bg,
          alignItems: "center",
          justifyContent: "center",
          flexDirection: "row",
          gap: t.spacing.s2,
          opacity: disabled && !busy ? 0.4 : 1,
        },
        style,
      ]}
    >
      {busy ? <ActivityIndicator size="small" color={colors.ink} /> : null}
      <Text style={[t.type.bodyStrong, { color: colors.ink, fontSize: size === "md" ? 14 : 15 }]}>{label}</Text>
    </Pressable>
  )
}
