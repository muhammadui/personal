import { useState } from "react"
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, View } from "react-native"
import { SafeAreaView } from "react-native-safe-area-context"
import type { AuthUser } from "../../auth/auth-client"
import { useTheme } from "../../theme/use-theme"
import { ForgotPasswordForm } from "./forgot-password-form"
import { SignInForm } from "./sign-in-form"
import { SignUpForm } from "./sign-up-form"

type Mode = "sign-in" | "sign-up" | "forgot"

type Props = {
  initialEmail?: string
  onSignedIn: (user: AuthUser, opts: { justSignedUp: boolean }) => Promise<void>
  /** Shown as a Back button on the sign-in step (used when signing in again from the app). */
  onCancel?: () => void
}

/** Sign in, create account and reset password, as on the web (apps/app/src/ui/auth/auth-screen.tsx). */
export function AuthScreen({ initialEmail = "", onSignedIn, onCancel }: Props) {
  const t = useTheme()
  const [mode, setMode] = useState<Mode>("sign-in")
  const [email, setEmail] = useState(initialEmail)
  const [notice, setNotice] = useState<string | null>(null)

  const go = (next: Mode, message: string | null = null) => {
    setNotice(message)
    setMode(next)
  }
  const back = mode !== "sign-in" ? () => go("sign-in") : onCancel

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: t.color.surface }}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <View style={{ minHeight: 52, paddingHorizontal: t.spacing.s3, paddingTop: t.spacing.s2, justifyContent: "center" }}>
          {back ? (
            <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={back} style={{ minWidth: 44, minHeight: 44, justifyContent: "center", paddingHorizontal: t.spacing.s2 }}>
              <Text style={[t.type.bodyStrong, { color: t.color.textAccent }]}>Back</Text>
            </Pressable>
          ) : null}
        </View>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ flexGrow: 1, paddingHorizontal: t.spacing.s6, paddingTop: t.spacing.s3, paddingBottom: t.spacing.s8 }}>
          {mode === "sign-in" ? (
            <SignInForm
              email={email}
              onEmailChange={setEmail}
              notice={notice}
              onForgot={() => go("forgot")}
              onCreateAccount={() => go("sign-up")}
              onSignedIn={(user) => onSignedIn(user, { justSignedUp: false })}
            />
          ) : mode === "sign-up" ? (
            <SignUpForm email={email} onEmailChange={setEmail} onSignIn={() => go("sign-in")} onSignedUp={(user) => onSignedIn(user, { justSignedUp: true })} />
          ) : (
            <ForgotPasswordForm email={email} onEmailChange={setEmail} onDone={() => go("sign-in", "Password changed. Sign in with your new password.")} />
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  )
}
