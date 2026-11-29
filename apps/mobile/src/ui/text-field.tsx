import { useState } from "react"
import { TextInput, type TextInputProps } from "react-native"
import { useTheme } from "../theme/use-theme"

type Props = TextInputProps & { invalid?: boolean }

/** `.input`: 48px, radius-md, line-control border; brand-blue when focused, danger when invalid. */
export function TextField({ invalid = false, style, onFocus, onBlur, ...rest }: Props) {
  const t = useTheme()
  const [focused, setFocused] = useState(false)
  return (
    <TextInput
      placeholderTextColor={t.color.inkFaint}
      cursorColor={t.color.brandBlue}
      selectionColor={t.color.brandBlue}
      onFocus={(e) => {
        setFocused(true)
        onFocus?.(e)
      }}
      onBlur={(e) => {
        setFocused(false)
        onBlur?.(e)
      }}
      style={[
        t.type.body,
        {
          height: 48,
          paddingHorizontal: 14,
          borderWidth: focused ? 2 : 1,
          borderColor: invalid ? t.color.danger : focused ? t.color.brandBlue : t.color.lineControl,
          borderRadius: t.radius.md,
          backgroundColor: t.color.surface,
          color: t.color.ink,
        },
        style,
      ]}
      {...rest}
    />
  )
}
