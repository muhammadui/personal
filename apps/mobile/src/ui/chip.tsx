import type { ReactNode } from "react"
import { Text, type StyleProp, type ViewStyle } from "react-native"
import { useTheme } from "../theme/use-theme"
import { PressScale } from "./press-scale"

type Props = {
  label: string
  on?: boolean
  onPress: () => void
  /** A small lucide icon before the label, in the label's colour. */
  icon?: (color: string) => ReactNode
  accessibilityLabel?: string
  style?: StyleProp<ViewStyle>
  testID?: string
}

/** `.chip`: 32px, radius-sm, 1px line-control; on = brand-blue fill, white text. Press scales to 0.96. */
export function Chip({ label, on = false, onPress, icon, accessibilityLabel, style, testID }: Props) {
  const t = useTheme()
  const ink = on ? t.color.inkOnBrand : t.color.inkSecondary
  return (
    <PressScale
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ selected: on }}
      onPress={onPress}
      testID={testID}
      scaleTo={0.96}
      hitSlop={6}
      style={[
        {
          height: 32,
          paddingHorizontal: 12,
          borderRadius: t.radius.sm,
          borderWidth: 1,
          borderColor: on ? t.color.brandBlue : t.color.lineControl,
          backgroundColor: on ? t.color.brandBlue : t.color.surface,
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "center",
          gap: 6,
        },
        style,
      ]}
    >
      {icon?.(ink)}
      <Text numberOfLines={1} style={{ fontFamily: t.type.bodyStrong.fontFamily, fontSize: 13, lineHeight: 16, color: ink }}>
        {label}
      </Text>
    </PressScale>
  )
}
