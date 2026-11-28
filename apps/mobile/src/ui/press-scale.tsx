import { useRef, type ReactNode } from "react"
import { Animated, Pressable, StyleSheet, type PressableProps, type StyleProp, type ViewStyle } from "react-native"
import { dur, ease, useReducedMotion } from "../theme/motion"

type Props = Omit<PressableProps, "style" | "children"> & {
  /** 0.97 for buttons, 0.94 for icon buttons and the FAB, 0.96 for chips (motion.md "Press"). */
  scaleTo?: number
  style?: StyleProp<ViewStyle>
  /** Extra style while pressed (a background change). */
  pressedStyle?: StyleProp<ViewStyle>
  children: ReactNode
}

/** A pressable that scales down while pressed and springs back (motion.md "Press"). */
export function PressScale({ scaleTo = 0.97, style, pressedStyle, children, onPressIn, onPressOut, ...rest }: Props) {
  const scale = useRef(new Animated.Value(1)).current
  const reduced = useReducedMotion()
  const go = (to: number, spring: boolean) => {
    if (reduced) return
    Animated.timing(scale, { toValue: to, duration: spring ? dur.base : dur.instant, easing: spring ? ease.spring : ease.standard, useNativeDriver: true }).start()
  }
  // Layout (flex, alignment, margins, position) belongs on the touch target; looks go on the scaled view.
  const { flex, flexGrow, flexShrink, flexBasis, alignSelf, margin, marginTop, marginBottom, marginLeft, marginRight, marginHorizontal, marginVertical, position, top, left, right, bottom, ...looks } =
    StyleSheet.flatten(style) ?? {}
  const outer = { flex, flexGrow, flexShrink, flexBasis, alignSelf, margin, marginTop, marginBottom, marginLeft, marginRight, marginHorizontal, marginVertical, position, top, left, right, bottom }
  return (
    <Pressable
      {...rest}
      style={outer}
      onPressIn={(e) => {
        go(scaleTo, false)
        onPressIn?.(e)
      }}
      onPressOut={(e) => {
        go(1, true)
        onPressOut?.(e)
      }}
    >
      {({ pressed }) => <Animated.View style={[looks, pressed ? pressedStyle : null, { transform: [{ scale }] }]}>{children}</Animated.View>}
    </Pressable>
  )
}
