import { useEffect, useState } from "react"
import { Pressable, ScrollView, Text, View } from "react-native"
import { SafeAreaView } from "react-native-safe-area-context"
import { sendCode, verifyEmail } from "../auth/auth-client"
import { useSession, useSessionContext } from "../session/session-provider"
import { useTheme } from "../theme/use-theme"
import { Button } from "../ui/button"
import { CodeInput } from "../ui/code-input"
import { Field } from "../ui/field"
import { TextLink } from "../ui/text-link"

const RESEND_S = 45

/** Verify.dc.html: right after sign-up, or from the "Confirm your email" banner. */
export function VerifyScreen({ onClose }: { onClose: () => void }) {
  const t = useTheme()
  const { user } = useSession()
  const { refreshUser } = useSessionContext()
  const [code, setCode] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [wait, setWait] = useState(RESEND_S)

  useEffect(() => {
    if (wait <= 0) return
    const timer = setTimeout(() => setWait((w) => w - 1), 1000)
    return () => clearTimeout(timer)
  }, [wait])

  const submit = async () => {
    setBusy(true)
    setError(null)
    const result = await verifyEmail(user.email, code)
    if (!result.ok) {
      setBusy(false)
      setError(result.message)
      return
    }
    await refreshUser()
    setBusy(false)
    onClose()
  }

  const resend = async () => {
    setError(null)
    const result = await sendCode(user.email, "email-verification")
    if (!result.ok) setError(result.message)
    setWait(RESEND_S)
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: t.color.surface }}>
      <View style={{ minHeight: 52, paddingHorizontal: t.spacing.s3, paddingTop: t.spacing.s2, justifyContent: "center" }}>
        <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={onClose} style={{ minWidth: 44, minHeight: 44, justifyContent: "center", paddingHorizontal: t.spacing.s2 }}>
          <Text style={[t.type.bodyStrong, { color: t.color.textAccent }]}>Back</Text>
        </Pressable>
      </View>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ flexGrow: 1, gap: t.spacing.s6, paddingHorizontal: t.spacing.s6, paddingTop: t.spacing.s3, paddingBottom: t.spacing.s8 }}>
        <View style={{ gap: t.spacing.s2 }}>
          <Text accessibilityRole="header" style={[t.type.title1, { color: t.color.ink }]}>
            Check your email
          </Text>
          <Text style={[t.type.body, { color: t.color.inkMuted }]}>
            We sent a 6-digit code to <Text style={{ color: t.color.ink, fontFamily: t.type.bodyStrong.fontFamily }}>{user.email}</Text>. It expires in 10 minutes.
          </Text>
        </View>
        <Field label="Verification code" error={error} hint="Paste the code or type it.">
          <CodeInput label="Verification code" value={code} onChange={setCode} autoFocus />
        </Field>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          <Text style={[t.type.meta, { color: t.color.inkMuted }]}>Didn't get it?</Text>
          <TextLink label={wait > 0 ? `Resend in 0:${String(wait).padStart(2, "0")}` : "Resend code"} disabled={wait > 0} onPress={() => void resend()} />
        </View>
        <View style={{ marginTop: "auto", gap: t.spacing.s3 }}>
          <Button testID="verify-submit" label={busy ? "Checking…" : "Verify email"} size="xl" busy={busy} disabled={code.length !== 6} onPress={() => void submit()} />
          <Button label="Do this later" variant="ghost" size="lg" onPress={onClose} />
          <Text style={[t.type.meta, { textAlign: "center", fontSize: 12, color: t.color.inkMuted }]}>You can use the app now. Confirm your email to keep syncing.</Text>
        </View>
      </ScrollView>
    </SafeAreaView>
  )
}
