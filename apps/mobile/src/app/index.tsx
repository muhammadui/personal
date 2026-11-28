import { useEffect, useState } from "react"
import { ActivityIndicator, View } from "react-native"
import { AuthScreen } from "../screens/auth/auth-screen"
import { TodayScreen } from "../screens/today-screen"
import { UnsafeScreen } from "../screens/unsafe-screen"
import { VerifyScreen } from "../screens/verify-screen"
import { useSessionContext } from "../session/session-provider"
import { useTheme } from "../theme/use-theme"

/** The app's front door: storage check, then sign-in or Today. */
export default function Home() {
  const t = useTheme()
  const { state, startSession } = useSessionContext()
  const [overlay, setOverlay] = useState<"verify" | "sign-in" | null>(null)
  const justSignedUp = state.status === "ready" && state.justSignedUp

  useEffect(() => {
    if (justSignedUp) setOverlay("verify")
  }, [justSignedUp])

  if (state.status === "checking") {
    return (
      <View style={{ flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: t.color.canvas }}>
        <ActivityIndicator color={t.color.brandBlue} />
      </View>
    )
  }
  if (state.status === "unsafe") return <UnsafeScreen />
  if (state.status === "signed-out") {
    return <AuthScreen onSignedIn={(user, opts) => startSession(user, opts)} />
  }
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
  return <TodayScreen onVerify={() => setOverlay("verify")} onSignInAgain={() => setOverlay("sign-in")} />
}
