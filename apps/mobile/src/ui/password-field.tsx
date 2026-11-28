import { useState } from "react"
import { Pressable, Text, View, type TextInputProps } from "react-native"
import { useTheme } from "../theme/use-theme"
import { TextField } from "./text-field"

type Props = Omit<TextInputProps, "secureTextEntry"> & { invalid?: boolean }

/** Password input with a Show/Hide control inside the field. */
export function PasswordField({ invalid, style, ...rest }: Props) {
  const t = useTheme()
  const [shown, setShown] = useState(false)
  return (
    <View style={{ justifyContent: "center" }}>
      <TextField
        {...rest}
        invalid={invalid ?? false}
        secureTextEntry={!shown}
        autoCapitalize="none"
        autoCorrect={false}
        style={[{ paddingRight: 72 }, style]}
      />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={shown ? "Hide password" : "Show password"}
        onPress={() => setShown((s) => !s)}
        hitSlop={4}
        style={{ position: "absolute", right: 4, height: 44, minWidth: 60, alignItems: "center", justifyContent: "center" }}
      >
        <Text style={[t.type.meta, { fontFamily: t.type.bodyStrong.fontFamily, color: t.color.textAccent }]}>{shown ? "Hide" : "Show"}</Text>
      </Pressable>
    </View>
  )
}
