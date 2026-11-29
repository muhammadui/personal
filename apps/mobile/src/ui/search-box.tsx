import { Search, X } from "lucide-react-native"
import { useState } from "react"
import { Pressable, TextInput, View } from "react-native"
import { useTheme } from "../theme/use-theme"

type Props = {
  value: string
  onChangeText: (v: string) => void
  placeholder: string
  /** Spoken name, e.g. "Search notes". */
  label: string
  height?: 44 | 48
  autoFocus?: boolean
  testID?: string
}

/** `.searchbox`: icon, input and a clear button; brand-blue border while focused. */
export function SearchBox({ value, onChangeText, placeholder, label, height = 44, autoFocus = false, testID }: Props) {
  const t = useTheme()
  const [focused, setFocused] = useState(false)
  return (
    <View
      style={{
        height,
        flexDirection: "row",
        alignItems: "center",
        gap: 8,
        paddingLeft: 12,
        paddingRight: 6,
        borderWidth: focused ? 2 : 1,
        borderColor: focused ? t.color.brandBlue : t.color.line,
        borderRadius: t.radius.md,
        backgroundColor: height === 48 ? t.color.surface : t.color.canvas,
      }}
    >
      <Search size={18} strokeWidth={2} color={t.color.inkMuted} />
      <TextInput
        testID={testID}
        accessibilityLabel={label}
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={t.color.inkFaint}
      cursorColor={t.color.brandBlue}
      selectionColor={t.color.brandBlue}
        autoFocus={autoFocus}
        autoCorrect={false}
        returnKeyType="search"
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        style={{ flex: 1, minWidth: 0, fontFamily: t.type.body.fontFamily, fontSize: 14, color: t.color.ink, paddingVertical: 0 }}
      />
      {value ? (
        <Pressable accessibilityRole="button" accessibilityLabel="Clear search" hitSlop={6} onPress={() => onChangeText("")} style={{ width: 32, height: 32, alignItems: "center", justifyContent: "center", borderRadius: t.radius.md }}>
          <X size={16} strokeWidth={2} color={t.color.inkSecondary} />
        </Pressable>
      ) : null}
    </View>
  )
}
