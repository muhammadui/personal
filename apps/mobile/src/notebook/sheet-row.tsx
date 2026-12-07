import type { ReactNode } from "react"
import { Pressable, Text, View } from "react-native"
import { useTheme } from "../theme/use-theme"

/** A row in a notebook menu sheet: icon, label and one line of detail (as on the web). */
export function SheetRow({ icon, label, detail, danger = false, disabled = false, onPress }: { icon: (c: string) => ReactNode; label: string; detail?: string; danger?: boolean; disabled?: boolean; onPress: () => void }) {
  const t = useTheme()
  const ink = danger ? t.color.danger : t.color.ink
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={detail ? `${label}. ${detail}` : label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => ({ minHeight: 56, flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 8, paddingHorizontal: 12, opacity: disabled ? 0.4 : 1, backgroundColor: pressed ? t.color.surfaceSunken : "transparent" })}
    >
      {icon(danger ? t.color.danger : t.color.inkMuted)}
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={[t.type.bodyStrong, { color: ink }]}>{label}</Text>
        {detail ? <Text style={[t.type.meta, { fontSize: 12, lineHeight: 16, color: t.color.inkMuted }]}>{detail}</Text> : null}
      </View>
    </Pressable>
  )
}
