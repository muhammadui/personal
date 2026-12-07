import { MAX_PIN_LENGTH, MIN_PIN_LENGTH, unlockNote, WrongPinError, type Stored } from "@personal/client"
import { Lock } from "lucide-react-native"
import { useCallback, useEffect, useState } from "react"
import { Text, View } from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { useTheme } from "../theme/use-theme"
import { BackHeader } from "../ui/back-header"
import { Button } from "../ui/button"
import { FadeIn } from "../ui/fade-in"
import { haptic } from "../ui/haptics"
import { PinDots, PinPad } from "../ui/pin-pad"
import { quickUnlock } from "./quick-unlock"

type Props = {
  note: Stored<"notes">
  onUnlock: (key: CryptoKey) => void
  onBack: () => void
  /** How the PIN is checked: a locked notebook checks it against its page keys (`unlockNotebook`). */
  unlock?: (note: Stored<"notes">, pin: string) => Promise<CryptoKey>
  /** "note", "notebook" or "whiteboard", in the copy. */
  noun?: string
}

/**
 * PhoneLocked: the note's title and a PIN pad; nothing of the body shows until the PIN is right.
 * The PIN is checked with the shared lock code (`unlockNote`), as on the web. The PIN can be 4 to
 * 8 digits and its length isn't stored, so the person taps the check key.
 */
export function LockedNoteScreen({ note, onUnlock, onBack, unlock = unlockNote, noun = "note" }: Props) {
  const t = useTheme()
  const insets = useSafeAreaInsets()
  const [pin, setPin] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [quick, setQuick] = useState<string | null>(null)

  const attempt = useCallback(
    async (value: string, typed: boolean) => {
      setBusy(true)
      try {
        const key = await unlock(note, value)
        haptic("success")
        if (typed) void quickUnlock()?.remember(note, value).catch((e: unknown) => console.warn("Could not remember the PIN", e))
        onUnlock(key)
      } catch (e) {
        setBusy(false)
        setPin("")
        haptic("error")
        if (e instanceof WrongPinError) setError("Wrong PIN. Try again.")
        else {
          console.error("Could not unlock note", e)
          setError(`Couldn't unlock this ${noun}. Try again.`)
        }
      }
    },
    [note, onUnlock, unlock, noun],
  )

  const tryQuick = useCallback(async () => {
    const method = quickUnlock()
    if (!method) return
    const value = await method.unlock(note).catch(() => null)
    if (value) await attempt(value, false)
  }, [note, attempt])

  // Face ID / fingerprint (N-B7), when registered for this note: offered and tried at once.
  useEffect(() => {
    const method = quickUnlock()
    if (!method) return
    let live = true
    void method.available(note).then((ok) => {
      if (!live || !ok) return
      setQuick(method.label)
      void tryQuick()
    })
    return () => {
      live = false
    }
  }, [note, tryQuick])

  return (
    <View testID="locked-note" style={{ flex: 1, backgroundColor: t.color.surface }}>
      <BackHeader label="Notes" onBack={onBack} />
      <View style={{ flex: 1, alignItems: "center", gap: 20, paddingHorizontal: 28, paddingTop: 16, paddingBottom: insets.bottom + 24 }}>
        <FadeIn>
          <View style={{ width: 64, height: 64, borderRadius: t.radius.lg, backgroundColor: t.color.brandNavy, alignItems: "center", justifyContent: "center" }}>
            <Lock size={28} strokeWidth={2} color={t.color.inkOnBrand} />
          </View>
        </FadeIn>
        <View style={{ gap: 6, alignItems: "center" }}>
          <Text accessibilityRole="header" style={[t.type.title2, { color: t.color.ink, textAlign: "center" }]}>
            {note.title || `Locked ${noun}`}
          </Text>
          <Text style={[t.type.meta, { color: t.color.inkMuted, textAlign: "center" }]}>This {noun} is locked. Enter your PIN, then tap the check.</Text>
        </View>
        <PinDots count={pin.length} length={Math.max(MIN_PIN_LENGTH, pin.length)} />
        {error ? (
          <Text accessibilityRole="alert" style={[t.type.meta, { color: t.color.danger }]}>
            {error}
          </Text>
        ) : null}
        {quick ? <Button label={quick} variant="secondary" onPress={() => void tryQuick()} disabled={busy} /> : null}
        <View style={{ flex: 1 }} />
        <PinPad
          value={pin}
          onChange={(next) => {
            haptic("tap")
            setError(null)
            setPin(next)
          }}
          length={MAX_PIN_LENGTH}
          disabled={busy}
          submitLabel="Unlock"
          onEnter={pin.length >= MIN_PIN_LENGTH ? () => void attempt(pin, true) : undefined}
        />
        <Text style={[t.type.meta, { fontSize: 12, color: t.color.inkMuted, textAlign: "center" }]}>Forgot the PIN? A locked {noun} can't be recovered without it.</Text>
      </View>
    </View>
  )
}
