import { Stack } from "expo-router"
import { useEffect, useMemo, useState, type ReactNode } from "react"
import { ActivityIndicator, StyleSheet, View } from "react-native"
import { QuickNoteOpener } from "../../notes/quick-note-opener"
import { ReminderOpener } from "../../reminders/reminder-opener"
import { AuthScreen } from "../../screens/auth/auth-screen"
import { UnsafeScreen } from "../../screens/unsafe-screen"
import { VerifyScreen } from "../../screens/verify-screen"
import { useSessionContext } from "../../session/session-provider"
import { AppPromptsProvider } from "../../shell/app-prompts"
import { QuickAddProvider } from "../../shell/quick-add-provider"
import { ThemeSync } from "../../shell/theme-sync"
import { useTheme } from "../../theme/use-theme"
import { ToastProvider } from "../../ui/toast-provider"

/** Screens that need the signed-in session. The navigator always stays mounted; these are guarded. */
const SIGNED_IN = ["(tabs)", "task/[id]", "lists/index", "lists/[id]", "note/[id]", "reminders", "trash", "settings"]

/**
 * Every signed-in screen sits under this layout: storage check, then sign-in (or the email code
 * after sign-up), then the app with its toast, quick add sheet and theme.
 */
export default function AppLayout() {
  const t = useTheme()
  const { state, startSession } = useSessionContext()
  const [overlay, setOverlay] = useState<"verify" | "sign-in" | null>(null)
  const ready = state.status === "ready"
  const justSignedUp = ready && state.justSignedUp
  const prompts = useMemo(() => ({ openVerify: () => setOverlay("verify"), openSignIn: () => setOverlay("sign-in") }), [])

  useEffect(() => {
    if (justSignedUp) setOverlay("verify")
  }, [justSignedUp])

  let gate: ReactNode = null
  if (state.status === "checking") {
    gate = (
      <View style={{ flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: t.color.canvas }}>
        <ActivityIndicator color={t.color.brandBlue} accessibilityLabel="Loading" />
      </View>
    )
  } else if (state.status === "unsafe") gate = <UnsafeScreen />
  else if (state.status === "signed-out") gate = <AuthScreen onSignedIn={(user, opts) => startSession(user, opts)} />
  else if (overlay === "verify" && !state.session.user.emailVerified) gate = <VerifyScreen onClose={() => setOverlay(null)} />
  else if (overlay === "sign-in") {
    gate = (
      <AuthScreen
        initialEmail={state.session.user.email}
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
        <QuickAddProvider enabled={ready}>
          {ready ? <ThemeSync /> : null}
          {ready ? <ReminderOpener /> : null}
          {ready ? <QuickNoteOpener /> : null}
          <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: t.color.canvas } }}>
            <Stack.Protected guard={ready}>
              {SIGNED_IN.map((name) => (
                <Stack.Screen key={name} name={name} />
              ))}
            </Stack.Protected>
            <Stack.Protected guard={!ready}>
              <Stack.Screen name="welcome" />
            </Stack.Protected>
          </Stack>
          {gate ? <View style={[StyleSheet.absoluteFill, { backgroundColor: t.color.canvas }]}>{gate}</View> : null}
        </QuickAddProvider>
      </ToastProvider>
    </AppPromptsProvider>
  )
}
