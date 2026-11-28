import { MIN_PASSWORD_LENGTH } from "@personal/client"
import { useState } from "react"
import { Text, View } from "react-native"
import { resetPassword, sendCode } from "../../auth/auth-client"
import { useTheme } from "../../theme/use-theme"
import { Banner } from "../../ui/banner"
import { Button } from "../../ui/button"
import { CodeInput } from "../../ui/code-input"
import { Field } from "../../ui/field"
import { PasswordField } from "../../ui/password-field"
import { TextField } from "../../ui/text-field"

type Props = { email: string; onEmailChange: (email: string) => void; onDone: () => void }

/** ForgotPassword.dc.html, with an emailed 6-digit code (that is how the server resets). */
export function ForgotPasswordForm({ email, onEmailChange, onDone }: Props) {
  const t = useTheme()
  const [step, setStep] = useState<"email" | "code">("email")
  const [code, setCode] = useState("")
  const [password, setPassword] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const requestCode = async () => {
    setBusy(true)
    setError(null)
    const result = await sendCode(email.trim(), "forget-password")
    setBusy(false)
    if (!result.ok) {
      setError(result.message)
      return
    }
    setStep("code")
  }

  const reset = async () => {
    if (password.length < MIN_PASSWORD_LENGTH) {
      setError(`Use ${MIN_PASSWORD_LENGTH} or more characters.`)
      return
    }
    setBusy(true)
    setError(null)
    const result = await resetPassword(email.trim(), code, password)
    setBusy(false)
    if (!result.ok) {
      setError(result.message)
      return
    }
    onDone()
  }

  if (step === "email") {
    return (
      <View style={{ flex: 1, gap: t.spacing.s5 }}>
        <View style={{ gap: t.spacing.s2 }}>
          <Text accessibilityRole="header" style={[t.type.title1, { color: t.color.ink }]}>
            Reset your password
          </Text>
          <Text style={[t.type.body, { color: t.color.inkMuted }]}>Enter your account email. We'll send a 6-digit code.</Text>
        </View>
        <Field label="Email" error={error}>
          <TextField
            testID="forgot-email"
            value={email}
            onChangeText={onEmailChange}
            keyboardType="email-address"
            autoComplete="email"
            autoCapitalize="none"
            autoCorrect={false}
            accessibilityLabel="Email"
          />
        </Field>
        <Button testID="forgot-send" label={busy ? "Sending…" : "Send code"} size="xl" busy={busy} disabled={!email.trim()} onPress={() => void requestCode()} />
        <Text style={[t.type.meta, { marginTop: "auto", textAlign: "center", fontSize: 12, color: t.color.inkMuted }]}>
          Resetting your password signs you out on your other devices. Notes on this device stay safe.
        </Text>
      </View>
    )
  }

  return (
    <View style={{ flex: 1, gap: t.spacing.s5 }}>
      <View style={{ gap: t.spacing.s2 }}>
        <Text accessibilityRole="header" style={[t.type.title1, { color: t.color.ink }]}>
          Check your email
        </Text>
        <Text style={[t.type.body, { color: t.color.inkMuted }]}>
          If an account exists for <Text style={{ color: t.color.ink, fontFamily: t.type.bodyStrong.fontFamily }}>{email.trim()}</Text>, a code is on its way.
        </Text>
      </View>
      <Field label="Code">
        <CodeInput label="Code" value={code} onChange={setCode} autoFocus />
      </Field>
      <Field label="New password" hint={`Use ${MIN_PASSWORD_LENGTH} or more characters.`} error={error}>
        <PasswordField testID="forgot-password" value={password} onChangeText={setPassword} autoComplete="new-password" textContentType="newPassword" accessibilityLabel="New password" />
      </Field>
      <Banner tone="info">The code expires in 10 minutes and works once.</Banner>
      <View style={{ marginTop: "auto", gap: 10 }}>
        <Button testID="forgot-reset" label={busy ? "Saving…" : "Set new password"} size="xl" busy={busy} disabled={code.length !== 6 || !password} onPress={() => void reset()} />
        <Button
          label="Use a different email"
          variant="ghost"
          size="lg"
          onPress={() => {
            setCode("")
            setStep("email")
          }}
        />
      </View>
    </View>
  )
}
