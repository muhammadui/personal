import { useRef, useState, type ComponentRef } from "react"
import { Pressable, Text, TextInput, View } from "react-native"
import { useTheme } from "../theme/use-theme"

type Props = { value: string; onChange: (code: string) => void; autoFocus?: boolean; label: string }

const LENGTH = 6

/**
 * `.code-input`: six 48x56 cells over one hidden text input, so typing, pasting and the system's
 * one-time-code autofill all work.
 */
export function CodeInput({ value, onChange, autoFocus = false, label }: Props) {
  const t = useTheme()
  const input = useRef<ComponentRef<typeof TextInput>>(null)
  const [focused, setFocused] = useState(autoFocus)
  return (
    <Pressable onPress={() => input.current?.focus()} accessibilityLabel={label} style={{ flexDirection: "row", gap: t.spacing.s2 }}>
      {Array.from({ length: LENGTH }, (_, i) => {
        const char = value[i] ?? ""
        const active = focused && i === Math.min(value.length, LENGTH - 1)
        return (
          <View
            key={i}
            style={{
              flex: 1,
              maxWidth: 48,
              height: 56,
              borderRadius: t.radius.md,
              borderWidth: active ? 2 : 1,
              borderColor: active ? t.color.brandBlue : char ? t.color.ink : t.color.lineControl,
              backgroundColor: t.color.surface,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Text style={[t.type.title2, { color: t.color.ink }]}>{char}</Text>
          </View>
        )
      })}
      <TextInput
        ref={input}
        value={value}
        onChangeText={(text) => onChange(text.replace(/\D/g, "").slice(0, LENGTH))}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        autoFocus={autoFocus}
        keyboardType="number-pad"
        textContentType="oneTimeCode"
        autoComplete="one-time-code"
        maxLength={LENGTH}
        accessibilityLabel={label}
        caretHidden
        style={{ position: "absolute", width: "100%", height: "100%", opacity: 0 }}
      />
    </Pressable>
  )
}
