import type { ReactNode } from "react"
import { View, type StyleProp, type ViewStyle } from "react-native"
import { useTheme } from "../theme/use-theme"
import { PressScale } from "./press-scale"

type Props = {
  /** Required: icon-only buttons need a spoken name. */
  label: string
  onPress: () => void
  /** Draw the icon in the given colour. */
  icon: (color: string) => ReactNode
  /** No border or background (`.icon-btn-plain`). */
  plain?: boolean
  /** A warn dot at the top right (`.pip`), e.g. unread notifications. */
  pip?: boolean
  size?: 32 | 44
  style?: StyleProp<ViewStyle>
  testID?: string
}

/** `.icon-btn` at the mobile size: 44×44, radius-md, 1px line border, 20px icon. Press scales to 0.94. */
export function IconButton({ label, onPress, icon, plain = false, pip = false, size = 44, style, testID }: Props) {
  const t = useTheme()
  return (
    <PressScale
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      testID={testID}
      scaleTo={0.94}
      hitSlop={size < 44 ? (44 - size) / 2 : 0}
      style={[
        {
          width: size,
          height: size,
          borderRadius: t.radius.md,
          borderWidth: plain ? 0 : 1,
          borderColor: t.color.line,
          backgroundColor: plain ? "transparent" : t.color.surface,
          alignItems: "center",
          justifyContent: "center",
        },
        style,
      ]}
      pressedStyle={{ backgroundColor: t.color.surfaceSunken }}
    >
      {icon(t.color.inkSecondary)}
      {pip ? (
        <View
          style={{ position: "absolute", top: 8, right: 8, width: 8, height: 8, borderRadius: t.radius.full, backgroundColor: t.color.warn, borderWidth: 2, borderColor: t.color.surface }}
        />
      ) : null}
    </PressScale>
  )
}
