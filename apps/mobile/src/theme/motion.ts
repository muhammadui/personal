import { useEffect, useState } from "react"
import { AccessibilityInfo, Easing } from "react-native"

/** Durations and easings from docs/design/motion.md (the same values as personal.css). */
export const dur = { instant: 80, fast: 140, base: 200, slow: 280, deliberate: 480 } as const

export const ease = {
  standard: Easing.bezier(0.2, 0, 0, 1),
  enter: Easing.bezier(0, 0, 0.2, 1),
  exit: Easing.bezier(0.4, 0, 1, 1),
  spring: Easing.bezier(0.34, 1.56, 0.64, 1),
} as const

/** Exits are 20% shorter than entries (motion.md). */
export const exitDur = (d: number) => Math.round(d * 0.8)

/**
 * True when the phone asks for reduced motion. Every animation then becomes an instant change
 * (opacity fades up to 120ms are allowed).
 */
export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false)
  useEffect(() => {
    let alive = true
    void AccessibilityInfo.isReduceMotionEnabled().then((v) => {
      if (alive) setReduced(v)
    })
    const sub = AccessibilityInfo.addEventListener("reduceMotionChanged", setReduced)
    return () => {
      alive = false
      sub.remove()
    }
  }, [])
  return reduced
}
