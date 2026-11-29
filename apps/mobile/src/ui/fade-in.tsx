import { useEffect, useRef, type ReactNode } from "react"
import { Animated, type StyleProp, type ViewStyle } from "react-native"
import { dur, ease, useReducedMotion } from "../theme/motion"

type Props = {
  children: ReactNode
  /** Position in a list: items fade in and rise 6px, staggered 30ms, for the first 8 only (motion.md "List enter"). */
  index?: number
  style?: StyleProp<ViewStyle>
}

/** "List enter" / "Page change": fade in with a small rise. Reduced motion: a short fade only. */
export function FadeIn({ children, index = 0, style }: Props) {
  const reduced = useReducedMotion()
  const animate = index < 8
  const opacity = useRef(new Animated.Value(animate ? 0 : 1)).current
  const rise = useRef(new Animated.Value(animate ? 6 : 0)).current
  useEffect(() => {
    if (!animate) return
    const delay = reduced ? 0 : index * 30
    Animated.parallel([
      Animated.timing(opacity, { toValue: 1, duration: reduced ? 120 : dur.base, delay, easing: ease.enter, useNativeDriver: true }),
      Animated.timing(rise, { toValue: 0, duration: reduced ? 0 : dur.base, delay, easing: ease.enter, useNativeDriver: true }),
    ]).start()
  }, [animate, index, opacity, reduced, rise])
  return <Animated.View style={[style, { opacity, transform: [{ translateY: rise }] }]}>{children}</Animated.View>
}
