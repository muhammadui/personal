import { Check } from "lucide-react-native"
import type { ReactNode } from "react"
import { Pressable, Text } from "react-native"
import { useTheme } from "../theme/use-theme"
import { List } from "../ui/list"
import { Sheet } from "../ui/sheet"

export type Option<T extends string> = { value: T; label: string; leading?: ReactNode }

type Props<T extends string> = { open: boolean; onClose: () => void; title: string; value: T; options: Option<T>[]; onPick: (v: T) => void }

/** A short list of choices in a sheet with a tick on the current one; picking closes it. */
export function OptionSheet<T extends string>({ open, onClose, title, value, options, onPick }: Props<T>) {
  const t = useTheme()
  return (
    <Sheet open={open} onClose={onClose} label={title}>
      <Text accessibilityRole="header" style={[t.type.title3, { color: t.color.ink }]}>
        {title}
      </Text>
      <List>
        {options.map((o) => {
          const on = o.value === value
          return (
            <Pressable
              key={o.value}
              accessibilityRole="radio"
              accessibilityLabel={o.label}
              accessibilityState={{ checked: on }}
              onPress={() => {
                onPick(o.value)
                onClose()
              }}
              style={({ pressed }) => ({ minHeight: 50, flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 12, backgroundColor: pressed ? t.color.surfaceSunken : "transparent" })}
            >
              {o.leading}
              <Text style={[t.type.bodyStrong, { flex: 1, fontFamily: t.type.meta.fontFamily, color: t.color.ink }]}>{o.label}</Text>
              {on ? <Check size={20} strokeWidth={2} color={t.color.textAccent} /> : null}
            </Pressable>
          )
        })}
      </List>
    </Sheet>
  )
}
