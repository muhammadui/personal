import { MIN_PASSWORD_LENGTH } from "@personal/client"
import { useState } from "react"
import { Text, View } from "react-native"
import { signUp, type AuthUser } from "../../auth/auth-client"
import { useTheme } from "../../theme/use-theme"
import { Button } from "../../ui/button"
import { Field } from "../../ui/field"
import { PasswordField } from "../../ui/password-field"
import { TextField } from "../../ui/text-field"
import { TextLink } from "../../ui/text-link"

type Props = { email: string; onEmailChange: (email: string) => void; onSignIn: () => void; onSignedUp: (user: AuthUser) => Promise<void> }

/** Signup.dc.html. Sign-up is limited to the server's allowlist; its message is shown as is. */
export function SignUpForm({ email, onEmailChange, onSignIn, onSignedUp }: Props) {
  const t = useTheme()
  const [name, setName] = useState("")
  const [password, setPassword] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [pwError, setPwError] = useState<string | null>(null)

  const submit = async () => {
    if (password.length < MIN_PASSWORD_LENGTH) {
      setPwError(`Use ${MIN_PASSWORD_LENGTH} or more characters.`)
      return
    }
    setPwError(null)
    setBusy(true)
    setError(null)
    const result = await signUp(name.trim(), email.trim(), password)
    if (!result.ok) {
      setBusy(false)
      setError(result.message)
      return
    }
    await onSignedUp(result.user)
  }

  return (
    <View style={{ flex: 1, gap: t.spacing.s5 }}>
      <View style={{ gap: 6 }}>
        <Text accessibilityRole="header" style={[t.type.title1, { color: t.color.ink }]}>
          Create your account
        </Text>
        <Text style={[t.type.body, { color: t.color.inkMuted }]}>One account for your phone, laptop and browser.</Text>
      </View>
      <Field label="Your name">
        <TextField testID="signup-name" value={name} onChangeText={setName} autoComplete="name" textContentType="name" accessibilityLabel="Your name" />
      </Field>
      <Field label="Email">
        <TextField
          testID="signup-email"
          value={email}
          onChangeText={onEmailChange}
          keyboardType="email-address"
          autoComplete="email"
          textContentType="emailAddress"
          autoCapitalize="none"
          autoCorrect={false}
          accessibilityLabel="Email"
        />
      </Field>
      <Field label="Password" hint={`Use ${MIN_PASSWORD_LENGTH} or more characters. A short sentence works well.`} error={pwError}>
        <PasswordField
          testID="signup-password"
          value={password}
          onChangeText={setPassword}
          autoComplete="new-password"
          textContentType="newPassword"
          placeholder={`At least ${MIN_PASSWORD_LENGTH} characters`}
          invalid={Boolean(pwError)}
          accessibilityLabel="Password"
        />
      </Field>
      {error ? (
        <Text accessibilityRole="alert" style={[t.type.caption, { fontSize: 12, lineHeight: 16, color: t.color.danger }]}>
          {error}
        </Text>
      ) : null}
      <View style={{ marginTop: "auto", gap: 14 }}>
        <Button
          testID="signup-submit"
          label={busy ? "Creating account…" : "Create account"}
          size="xl"
          busy={busy}
          disabled={!name.trim() || !email.trim() || !password}
          onPress={() => void submit()}
        />
        <View style={{ flexDirection: "row", justifyContent: "center", alignItems: "center", gap: 4 }}>
          <Text style={[t.type.meta, { color: t.color.inkMuted }]}>Already have an account?</Text>
          <TextLink label="Sign in" onPress={onSignIn} />
        </View>
      </View>
    </View>
  )
}
