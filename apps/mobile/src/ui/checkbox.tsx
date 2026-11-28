import { useEffect, useRef } from "react"
import { Animated, Pressable, View } from "react-native"
import Svg, { Path } from "react-native-svg"
import { dur, ease, useReducedMotion } from "../theme/motion"
import { useTheme } from "../theme/use-theme"

type Props = { checked: boolean; label: string; onToggle: () => void; warn?: boolean; testID?: string }

const AnimatedPath = Animated.createAnimatedComponent(Path)
const TICK_LENGTH = 20

/**
 * `.check`: a 20×20 box with a 44×44 touch area. Ticking fills it brand-blue with a pop
 * (0.8 → 1.08 → 1, slow, spring) and draws the tick (base, 60ms delay), as in motion.md.
 */
export function Checkbox({ checked, label, onToggle, warn = false, testID }: Props) {
  const t = useTheme()
  const reduced = useReducedMotion()
  const scale = useRef(new Animated.Value(1)).current
  const draw = useRef(new Animated.Value(checked ? 0 : TICK_LENGTH)).current
  const first = useRef(true)

  useEffect(() => {
    if (first.current) {
      first.current = false
      return
    }
    if (reduced) {
      draw.setValue(checked ? 0 : TICK_LENGTH)
      return
    }
    if (checked) {
      scale.setValue(0.8)
      Animated.parallel([
        Animated.sequence([
          Animated.timing(scale, { toValue: 1.08, duration: dur.slow * 0.6, easing: ease.spring, useNativeDriver: true }),
          Animated.timing(scale, { toValue: 1, duration: dur.slow * 0.4, easing: ease.standard, useNativeDriver: true }),
        ]),
        Animated.timing(draw, { toValue: 0, duration: dur.base, delay: 60, easing: ease.enter, useNativeDriver: false }),
      ]).start()
    } else {
      draw.setValue(TICK_LENGTH)
    }
  }, [checked, reduced, scale, draw])

  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityLabel={label}
      accessibilityState={{ checked }}
      onPress={onToggle}
      testID={testID}
      style={{ width: 44, height: 44, marginVertical: -6, marginLeft: -10, marginRight: -8, alignItems: "center", justifyContent: "center" }}
    >
      <Animated.View
        style={{
          width: 20,
          height: 20,
          borderRadius: t.radius.sm,
          borderWidth: 1.5,
          borderColor: checked ? t.color.brandBlue : warn ? t.color.warn : t.color.lineControl,
          backgroundColor: checked ? t.color.brandBlue : t.color.surface,
          alignItems: "center",
          justifyContent: "center",
          transform: [{ scale }],
        }}
      >
        {checked ? (
          <View>
            <Svg width={14} height={14} viewBox="0 0 24 24">
              <AnimatedPath d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke={t.color.inkOnBrand} strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round" strokeDasharray={[TICK_LENGTH, TICK_LENGTH]} strokeDashoffset={draw} />
            </Svg>
          </View>
        ) : null}
      </Animated.View>
    </Pressable>
  )
}
