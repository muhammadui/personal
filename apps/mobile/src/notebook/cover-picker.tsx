import { COVERS } from "@personal/client"
import { Pressable, View } from "react-native"
import { tokenColour } from "../theme/token-colour"
import { useTheme } from "../theme/use-theme"

/** A notebook's cover colour: 44px squares in the cover tokens; the chosen one has a brand-blue ring. */
export function CoverPicker({ value, onChange }: { value: string; onChange: (id: string) => void }) {
  const t = useTheme()
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel="Cover" style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
      {COVERS.map((c) => {
        const on = value === c.id
        return (
          <Pressable
            key={c.id}
            accessibilityRole="radio"
            accessibilityState={{ checked: on }}
            accessibilityLabel={c.label}
            onPress={() => onChange(c.id)}
            style={{ padding: 2, borderRadius: t.radius.lg, borderWidth: 2, borderColor: on ? t.color.brandBlue : "transparent" }}
          >
            <View style={{ width: 40, height: 40, borderRadius: t.radius.md, borderWidth: 1, borderColor: t.color.line, backgroundColor: tokenColour(t.color, c.token) }} />
          </Pressable>
        )
      })}
    </View>
  )
}
