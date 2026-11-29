import { useEffect, useRef, useState } from "react"
import { TextInput, type StyleProp, type TextStyle } from "react-native"
import { useTheme } from "../theme/use-theme"

type Props = {
  value: string
  onCommit: (value: string) => void
  label: string
  placeholder?: string
  multiline?: boolean
  style?: StyleProp<TextStyle>
  testID?: string
}

/** Text that saves when you leave the field (or press Done on a single line). Takes changes from sync unless you are typing. */
export function EditableText({ value, onCommit, label, placeholder, multiline = false, style, testID }: Props) {
  const t = useTheme()
  const [draft, setDraft] = useState(value)
  const focused = useRef(false)
  useEffect(() => {
    if (!focused.current) setDraft(value)
  }, [value])
  const commit = () => {
    focused.current = false
    if (draft !== value) onCommit(draft)
  }
  return (
    <TextInput
      testID={testID}
      accessibilityLabel={label}
      value={draft}
      placeholder={placeholder}
      placeholderTextColor={t.color.inkFaint}
      cursorColor={t.color.brandBlue}
      selectionColor={t.color.brandBlue}
      multiline
      blurOnSubmit={!multiline}
      returnKeyType={multiline ? "default" : "done"}
      onFocus={() => {
        focused.current = true
      }}
      onChangeText={setDraft}
      onBlur={commit}
      onSubmitEditing={multiline ? undefined : commit}
      style={[{ padding: 0, color: t.color.ink, textAlignVertical: "top" }, style]}
    />
  )
}
