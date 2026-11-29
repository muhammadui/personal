import { useEffect, useRef, useState, type ReactNode } from "react"
import { Animated, Dimensions, KeyboardAvoidingView, Modal, PanResponder, Platform, Pressable, ScrollView, View } from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { dur, ease, useReducedMotion } from "../theme/motion"
import { useTheme } from "../theme/use-theme"

type Props = {
  open: boolean
  onClose: () => void
  /** Spoken name of the sheet. */
  label: string
  children: ReactNode
  /** Gap between the sheet's blocks (16 in most designs, 18 in quick add). */
  gap?: number
  testID?: string
}

/**
 * `.sheet` + `.scrim`: radius-xl top corners, a 36×4 handle, slides up from 100% (slow, enter)
 * over a fading scrim; dismiss by dragging the handle down, tapping the scrim or Back; exits in
 * 220ms. Reduced motion: appears and leaves at once.
 */
export function Sheet({ open, onClose, label, children, gap = 16, testID }: Props) {
  const t = useTheme()
  const insets = useSafeAreaInsets()
  const reduced = useReducedMotion()
  const [mounted, setMounted] = useState(open)
  const height = Dimensions.get("window").height
  const y = useRef(new Animated.Value(height)).current
  const scrim = useRef(new Animated.Value(0)).current
  const closeRef = useRef(onClose)
  closeRef.current = onClose

  useEffect(() => {
    if (open) {
      setMounted(true)
      if (reduced) {
        y.setValue(0)
        Animated.timing(scrim, { toValue: 1, duration: 120, useNativeDriver: true }).start()
        return
      }
      y.setValue(height)
      Animated.parallel([
        Animated.timing(y, { toValue: 0, duration: dur.slow, easing: ease.enter, useNativeDriver: true }),
        Animated.timing(scrim, { toValue: 1, duration: dur.slow, easing: ease.enter, useNativeDriver: true }),
      ]).start()
    } else if (mounted) {
      Animated.parallel([
        Animated.timing(y, { toValue: reduced ? 0 : height, duration: reduced ? 0 : 220, easing: ease.exit, useNativeDriver: true }),
        Animated.timing(scrim, { toValue: 0, duration: reduced ? 120 : 220, easing: ease.exit, useNativeDriver: true }),
      ]).start(() => setMounted(false))
    }
    // `mounted` only matters when closing; reacting to it would replay the open animation.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, reduced, height, y, scrim])

  const pan = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_, g) => g.dy > 6,
      onPanResponderMove: (_, g) => y.setValue(Math.max(0, g.dy)),
      onPanResponderRelease: (_, g) => {
        if (g.dy > 100 || g.vy > 0.8) closeRef.current()
        else Animated.timing(y, { toValue: 0, duration: dur.base, easing: ease.standard, useNativeDriver: true }).start()
      },
    }),
  ).current

  if (!mounted) return null

  return (
    <Modal visible transparent statusBarTranslucent navigationBarTranslucent animationType="none" onRequestClose={onClose}>
      <Animated.View style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: t.color.scrim, opacity: scrim }}>
        <Pressable accessibilityRole="button" accessibilityLabel="Close" style={{ flex: 1 }} onPress={onClose} />
      </Animated.View>
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : "height"} style={{ flex: 1, justifyContent: "flex-end" }} pointerEvents="box-none">
        <Animated.View
          testID={testID}
          accessibilityViewIsModal
          accessibilityLabel={label}
          style={{
            maxHeight: "92%",
            backgroundColor: t.color.surface,
            borderTopLeftRadius: t.radius.xl,
            borderTopRightRadius: t.radius.xl,
            boxShadow: t.shadow.lg,
            transform: [{ translateY: y }],
          }}
        >
          <View {...pan.panHandlers} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ paddingTop: 8, paddingBottom: 4, alignItems: "center" }}>
            <View style={{ width: 36, height: 4, borderRadius: t.radius.xs, backgroundColor: t.color.lineControl }} />
          </View>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: t.spacing.s5, paddingTop: 12, paddingBottom: Math.max(insets.bottom, 12) + 22, gap }}>
            {children}
          </ScrollView>
        </Animated.View>
      </KeyboardAvoidingView>
    </Modal>
  )
}
