import { TAB_COLOURS } from "@personal/client"
import { Ban } from "lucide-react-native"
import { Pressable, View } from "react-native"
import { tokenColour } from "../theme/token-colour"
import { useTheme } from "../theme/use-theme"

/** Coloured tab choice for a page (R1-7): none, or one of the tab colours. */
export function TabPicker({ value, onChange }: { value: string | null; onChange: (token: string | null) => void }) {
  const t = useTheme()
  const options: { token: string | null; label: string }[] = [{ token: null, label: "No tab" }, ...TAB_COLOURS.map((c) => ({ token: c.token, label: `${c.label} tab` }))]
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel="Tab colour" style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
      {options.map((o) => {
        const on = (value ?? null) === o.token
        return (
          <Pressable
            key={o.label}
            accessibilityRole="radio"
            accessibilityState={{ checked: on }}
            accessibilityLabel={o.label}
            onPress={() => onChange(o.token)}
            hitSlop={4}
            style={{ padding: 2, borderRadius: t.radius.lg, borderWidth: 2, borderColor: on ? t.color.brandBlue : "transparent" }}
          >
            <View
              style={{
                width: 32,
                height: 32,
                borderRadius: t.radius.md,
                borderWidth: 1,
                borderColor: t.color.line,
                alignItems: "center",
                justifyContent: "center",
                backgroundColor: o.token ? tokenColour(t.color, o.token) : t.color.surface,
              }}
            >
              {o.token ? null : <Ban size={16} strokeWidth={2} color={t.color.inkMuted} />}
            </View>
          </Pressable>
        )
      })}
    </View>
  )
}
