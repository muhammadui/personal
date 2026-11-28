import { Pressable, Text, View } from "react-native"
import { useTheme } from "../theme/use-theme"

type Props<T extends string> = { label: string; value: T; options: { value: T; label: string }[]; onChange: (v: T) => void }

/** `.seg`: surface-sunken track, radius-md, 3px padding; the selected button is surface with shadow-sm. */
export function SegmentedControl<T extends string>({ label, value, options, onChange }: Props<T>) {
  const t = useTheme()
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label} style={{ flexDirection: "row", padding: 3, gap: 2, backgroundColor: t.color.surfaceSunken, borderRadius: t.radius.md }}>
      {options.map((o) => {
        const on = o.value === value
        return (
          <Pressable
            key={o.value}
            accessibilityRole="radio"
            accessibilityLabel={o.label}
            accessibilityState={{ checked: on }}
            onPress={() => onChange(o.value)}
            style={{
              flex: 1,
              height: 38,
              borderRadius: t.radius.sm,
              alignItems: "center",
              justifyContent: "center",
              backgroundColor: on ? t.color.surface : "transparent",
              boxShadow: on ? t.shadow.sm : undefined,
            }}
          >
            <Text style={{ fontFamily: t.type.bodyStrong.fontFamily, fontSize: 13, lineHeight: 16, color: on ? t.color.ink : t.color.inkMuted }}>{o.label}</Text>
          </Pressable>
        )
      })}
    </View>
  )
}
