import { timeZoneChoices, timeZoneLabel } from "@personal/client"
import { Check } from "lucide-react-native"
import { useMemo, useState } from "react"
import { Pressable, Text } from "react-native"
import { useTheme } from "../theme/use-theme"
import { List } from "../ui/list"
import { SearchBox } from "../ui/search-box"
import { Sheet } from "../ui/sheet"

type Props = { open: boolean; onClose: () => void; value: string; onPick: (zone: string) => void }

/** Pick a time zone from the shared list, with a search box. */
export function TimeZoneSheet({ open, onClose, value, onPick }: Props) {
  const t = useTheme()
  const [query, setQuery] = useState("")
  const zones = useMemo(() => timeZoneChoices(value), [value])
  const q = query.trim().toLowerCase().replace(/\s+/g, "_")
  const shown = (q ? zones.filter((z) => z.toLowerCase().includes(q)) : zones).slice(0, 80)
  return (
    <Sheet open={open} onClose={onClose} label="Time zone">
      <Text accessibilityRole="header" style={[t.type.title3, { color: t.color.ink }]}>
        Time zone
      </Text>
      <SearchBox label="Find a time zone" value={query} onChangeText={setQuery} placeholder="Lagos" />
      <List>
        {shown.map((z) => {
          const on = z === value
          return (
            <Pressable
              key={z}
              accessibilityRole="radio"
              accessibilityLabel={timeZoneLabel(z)}
              accessibilityState={{ checked: on }}
              onPress={() => {
                onPick(z)
                onClose()
              }}
              style={({ pressed }) => ({ minHeight: 48, flexDirection: "row", alignItems: "center", paddingHorizontal: 12, backgroundColor: pressed ? t.color.surfaceSunken : "transparent" })}
            >
              <Text style={[t.type.body, { flex: 1, color: t.color.ink }]}>{timeZoneLabel(z)}</Text>
              {on ? <Check size={20} strokeWidth={2} color={t.color.textAccent} /> : null}
            </Pressable>
          )
        })}
      </List>
    </Sheet>
  )
}
