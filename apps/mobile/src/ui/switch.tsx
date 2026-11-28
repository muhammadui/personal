import { useEffect, useRef } from "react"
import { Animated, Pressable } from "react-native"
import { dur, ease, useReducedMotion } from "../theme/motion"
import { useTheme } from "../theme/use-theme"

type Props = { label: string; checked: boolean; onChange: (v: boolean) => void; testID?: string }

/** `.switch`: 40×24, the knob slides with the spring easing (base). role switch with its state. */
export function Switch({ label, checked, onChange, testID }: Props) {
  const t = useTheme()
  const reduced = useReducedMotion()
  const x = useRef(new Animated.Value(checked ? 16 : 0)).current
  useEffect(() => {
    if (reduced) x.setValue(checked ? 16 : 0)
    else Animated.timing(x, { toValue: checked ? 16 : 0, duration: dur.base, easing: ease.spring, useNativeDriver: true }).start()
  }, [checked, reduced, x])
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityLabel={label}
      accessibilityState={{ checked }}
      onPress={() => onChange(!checked)}
      testID={testID}
      hitSlop={10}
      style={{ width: 40, height: 24, borderRadius: t.radius.full, backgroundColor: checked ? t.color.brandBlue : t.color.lineControl }}
    >
      <Animated.View
        style={{ position: "absolute", top: 3, left: 3, width: 18, height: 18, borderRadius: t.radius.full, backgroundColor: t.color.inkOnBrand, boxShadow: t.shadow.sm, transform: [{ translateX: x }] }}
      />
    </Pressable>
  )
}
