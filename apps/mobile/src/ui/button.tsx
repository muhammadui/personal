import type { ReactNode } from "react"
import { ActivityIndicator, Text, type StyleProp, type ViewStyle } from "react-native"
import { useTheme } from "../theme/use-theme"
import { PressScale } from "./press-scale"

type Props = {
  label: string
  onPress: () => void
  variant?: "primary" | "secondary" | "ghost"
  /** sm 32, md 40, lg 48, xl 52 (components.md). */
  size?: "sm" | "md" | "lg" | "xl"
  /** "danger" paints a ghost button's label red (Delete, Sign out). */
  tone?: "default" | "danger"
  /** A lucide icon shown before the label, drawn in the label's colour. */
  icon?: (color: string) => ReactNode
  busy?: boolean
  disabled?: boolean
  style?: StyleProp<ViewStyle>
  testID?: string
  accessibilityLabel?: string
}

const HEIGHT = { sm: 32, md: 40, lg: 48, xl: 52 } as const
const PAD = { sm: 12, md: 16, lg: 20, xl: 24 } as const

/** `.btn` from the design kit. One primary per screen. Disabled is 40% opacity. Press scales to 0.97. */
export function Button({ label, onPress, variant = "primary", size = "md", tone = "default", icon, busy = false, disabled = false, style, testID, accessibilityLabel }: Props) {
  const t = useTheme()
  const off = disabled || busy
  const c = {
    primary: { bg: t.color.brandBlue, pressed: t.color.brandBlueHover, ink: t.color.inkOnBrand, border: t.color.brandBlue },
    secondary: { bg: t.color.surface, pressed: t.color.surfaceSunken, ink: t.color.ink, border: t.color.lineControl },
    ghost: { bg: "transparent", pressed: t.color.surfaceSunken, ink: t.color.textAccent, border: "transparent" },
  }[variant]
  const ink = tone === "danger" ? t.color.danger : c.ink
  return (
    <PressScale
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled: off, busy }}
      disabled={off}
      onPress={onPress}
      testID={testID}
      hitSlop={size === "sm" ? 6 : 0}
      style={[
        {
          height: HEIGHT[size],
          paddingHorizontal: PAD[size],
          borderRadius: t.radius.md,
          borderWidth: 1,
          borderColor: c.border,
          backgroundColor: c.bg,
          alignItems: "center",
          justifyContent: "center",
          flexDirection: "row",
          gap: t.spacing.s2,
          opacity: disabled && !busy ? 0.4 : 1,
        },
        style,
      ]}
      pressedStyle={{ backgroundColor: c.pressed }}
    >
      {busy ? <ActivityIndicator size="small" color={ink} /> : icon?.(ink)}
      <Text numberOfLines={1} style={[t.type.bodyStrong, { color: ink, fontSize: size === "sm" ? 13 : size === "md" ? 14 : 15, lineHeight: 18 }]}>
        {label}
      </Text>
    </PressScale>
  )
}
