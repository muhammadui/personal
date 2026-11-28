import { useState } from "react"
import { Text, View } from "react-native"
import { signIn, type AuthUser } from "../../auth/auth-client"
import { useTheme } from "../../theme/use-theme"
import { Banner } from "../../ui/banner"
import { Button } from "../../ui/button"
import { Field } from "../../ui/field"
import { PasswordField } from "../../ui/password-field"
import { TextField } from "../../ui/text-field"
import { TextLink } from "../../ui/text-link"

type Props = {
  email: string
  onEmailChange: (email: string) => void
  notice: string | null
  onForgot: () => void
  onCreateAccount: () => void
  onSignedIn: (user: AuthUser) => Promise<void>
}

/** Signin.dc.html, with the web app's copy (apps/app/src/ui/auth/sign-in-form.tsx). */
export function SignInForm({ email, onEmailChange, notice, onForgot, onCreateAccount, onSignedIn }: Props) {
  const t = useTheme()
  const [password, setPassword] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const submit = async () => {
    setBusy(true)
    setError(null)
    const result = await signIn(email.trim(), password)
    if (!result.ok) {
      setBusy(false)
      setError(result.message)
      return
    }
    await onSignedIn(result.user)
  }

  return (
    <View style={{ flex: 1, gap: t.spacing.s5 }}>
      <View style={{ gap: 6 }}>
        <Text accessibilityRole="header" style={[t.type.title1, { color: t.color.ink }]}>
          Welcome back
        </Text>
        <Text style={[t.type.body, { color: t.color.inkMuted }]}>Sign in to sync your notes and tasks to this device.</Text>
      </View>
      {notice ? <Banner tone="success">{notice}</Banner> : null}
      <Field label="Email">
        <TextField
          testID="signin-email"
          value={email}
          onChangeText={onEmailChange}
          keyboardType="email-address"
          autoComplete="email"
          textContentType="emailAddress"
          autoCapitalize="none"
          autoCorrect={false}
          placeholder="you@example.com"
          accessibilityLabel="Email"
        />
      </Field>
      <Field label="Password" error={error} aside={<TextLink label="Forgot password?" onPress={onForgot} style={{ fontFamily: t.type.bodyStrong.fontFamily }} />}>
        <PasswordField
          testID="signin-password"
          value={password}
          onChangeText={setPassword}
          autoComplete="current-password"
          textContentType="password"
          invalid={Boolean(error)}
          accessibilityLabel="Password"
          onSubmitEditing={() => void submit()}
        />
      </Field>
      <Button testID="signin-submit" label={busy ? "Signing in…" : "Sign in"} size="xl" busy={busy} disabled={!email.trim() || !password} onPress={() => void submit()} />
      <View style={{ marginTop: "auto", gap: t.spacing.s3 }}>
        <Banner tone="info">Your notes download to this device after sign-in, so they keep working offline.</Banner>
        <View style={{ flexDirection: "row", justifyContent: "center", alignItems: "center", gap: 4 }}>
          <Text style={[t.type.meta, { color: t.color.inkMuted }]}>New to Personal?</Text>
          <TextLink label="Create an account" onPress={onCreateAccount} />
        </View>
      </View>
    </View>
  )
}
