import { useEffect, useRef } from "react"
import type { TextInputInstance } from "react-native"

/**
 * Focus a field once its sheet has slid in. `autoFocus` inside a Modal is unreliable on Android,
 * so this waits for the sheet animation (slow, 280ms) before opening the keyboard.
 */
export function useFocusOnOpen(enabled: boolean) {
  const ref = useRef<TextInputInstance>(null)
  useEffect(() => {
    if (!enabled) return
    const timer = setTimeout(() => ref.current?.focus(), 320)
    return () => clearTimeout(timer)
  }, [enabled])
  return ref
}
