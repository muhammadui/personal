import { Stack } from "expo-router"
import { useEffect, useMemo, useState } from "react"
import { ActivityIndicator, View } from "react-native"
import { AuthScreen } from "../../screens/auth/auth-screen"
import { UnsafeScreen } from "../../screens/unsafe-screen"
import { VerifyScreen } from "../../screens/verify-screen"
import { useSessionContext } from "../../session/session-provider"
import { AppPromptsProvider } from "../../shell/app-prompts"
import { QuickAddProvider } from "../../shell/quick-add-provider"
import { ThemeSync } from "../../shell/theme-sync"
import { useTheme } from "../../theme/use-theme"
import { ToastProvider } from "../../ui/toast-provider"

/**
 * Every signed-in screen sits under this layout: storage check, then sign-in (or the email code
 * after sign-up), then the app with its toast, quick add sheet and theme.
 */
export default function AppLayout() {
  const t = useTheme()
  const { state, startSession } = useSessionContext()
  const [overlay, setOverlay] = useState<"verify" | "sign-in" | null>(null)
  const justSignedUp = state.status === "ready" && state.justSignedUp
  const prompts = useMemo(() => ({ openVerify: () => setOverlay("verify"), openSignIn: () => setOverlay("sign-in") }), [])

  useEffect(() => {
    if (justSignedUp) setOverlay("verify")
  }, [justSignedUp])

  if (state.status === "checking") {
    return (
      <View style={{ flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: t.color.canvas }}>
        <ActivityIndicator color={t.color.brandBlue} accessibilityLabel="Loading" />
      </View>
    )
  }
  if (state.status === "unsafe") return <UnsafeScreen />
  if (state.status === "signed-out") return <AuthScreen onSignedIn={(user, opts) => startSession(user, opts)} />
  const { user } = state.session
  if (overlay === "verify" && !user.emailVerified) return <VerifyScreen onClose={() => setOverlay(null)} />
  if (overlay === "sign-in") {
    return (
      <AuthScreen
        initialEmail={user.email}
        onCancel={() => setOverlay(null)}
        onSignedIn={async (u) => {
          setOverlay(null)
          await startSession(u)
        }}
      />
    )
  }

  return (
    <AppPromptsProvider value={prompts}>
      <ToastProvider>
        <QuickAddProvider>
          <ThemeSync />
          <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: t.color.canvas } }} />
        </QuickAddProvider>
      </ToastProvider>
    </AppPromptsProvider>
  )
}
