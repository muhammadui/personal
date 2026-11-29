import { CircleCheck } from "lucide-react-native"
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import { usePathname } from "expo-router"
import { Animated, Pressable, Text } from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { dur, ease, useReducedMotion } from "../theme/motion"
import { useTheme } from "../theme/use-theme"

type Toast = { message: string; actionLabel?: string; onAction?: () => void }
type Ctx = { showToast: (toast: Toast) => void }

const ToastContext = createContext<Ctx | null>(null)
const TAB_PATHS = new Set(["/today", "/notes", "/upcoming", "/search"])

/**
 * `.toast`: brand-navy, white text, radius-lg, shadow-lg, optional Undo in brand-lavender. Rises
 * 8px and fades in, stays 4s (5s with Undo), fades out. Sits above the tab bar on tab screens.
 */
export function ToastProvider({ children }: { children: ReactNode }) {
  const t = useTheme()
  const reduced = useReducedMotion()
  const [toast, setToast] = useState<Toast | null>(null)
  const insets = useSafeAreaInsets()
  const pathname = usePathname()
  // Above the tab bar on the four tab screens (PhoneToday: 110px from the bottom), else near the edge.
  const bottom = TAB_PATHS.has(pathname) ? insets.bottom + 96 : insets.bottom + 24
  const opacity = useRef(new Animated.Value(0)).current
  const rise = useRef(new Animated.Value(8)).current
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const hide = useCallback(() => {
    Animated.parallel([
      Animated.timing(opacity, { toValue: 0, duration: reduced ? 120 : 220, easing: ease.exit, useNativeDriver: true }),
      Animated.timing(rise, { toValue: reduced ? 0 : 8, duration: reduced ? 0 : 220, easing: ease.exit, useNativeDriver: true }),
    ]).start(() => setToast(null))
  }, [opacity, rise, reduced])

  const showToast = useCallback(
    (next: Toast) => {
      if (timer.current) clearTimeout(timer.current)
      setToast(next)
      opacity.setValue(0)
      rise.setValue(reduced ? 0 : 8)
      Animated.parallel([
        Animated.timing(opacity, { toValue: 1, duration: reduced ? 120 : dur.slow, easing: ease.enter, useNativeDriver: true }),
        Animated.timing(rise, { toValue: 0, duration: reduced ? 0 : dur.slow, easing: ease.enter, useNativeDriver: true }),
      ]).start()
      timer.current = setTimeout(hide, next.actionLabel ? 5000 : 4000)
    },
    [hide, opacity, rise, reduced],
  )

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current)
  }, [])

  const value = useMemo(() => ({ showToast }), [showToast])

  return (
    <ToastContext.Provider value={value}>
      {children}
      {toast ? (
        <Animated.View
          accessibilityLiveRegion="polite"
          accessibilityRole="alert"
          style={{
            position: "absolute",
            left: 16,
            right: 16,
            bottom,
            flexDirection: "row",
            alignItems: "center",
            gap: 12,
            paddingVertical: 12,
            paddingLeft: 16,
            paddingRight: 14,
            backgroundColor: t.color.brandNavy,
            borderRadius: t.radius.lg,
            boxShadow: t.shadow.lg,
            opacity,
            transform: [{ translateY: rise }],
          }}
        >
          <CircleCheck size={18} strokeWidth={2} color={t.color.brandLavender} />
          <Text style={{ flex: 1, fontFamily: t.type.meta.fontFamily, fontSize: 14, lineHeight: 20, color: t.color.inkOnBrand }}>{toast.message}</Text>
          {toast.actionLabel ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={toast.actionLabel}
              hitSlop={8}
              onPress={() => {
                toast.onAction?.()
                if (timer.current) clearTimeout(timer.current)
                hide()
              }}
              style={{ padding: 8 }}
            >
              <Text style={{ fontFamily: t.type.title1.fontFamily, fontSize: 14, lineHeight: 18, color: t.color.brandLavender }}>{toast.actionLabel}</Text>
            </Pressable>
          ) : null}
        </Animated.View>
      ) : null}
    </ToastContext.Provider>
  )
}

export function useToast(): Ctx {
  const ctx = useContext(ToastContext)
  if (!ctx) throw new Error("useToast outside ToastProvider")
  return ctx
}
