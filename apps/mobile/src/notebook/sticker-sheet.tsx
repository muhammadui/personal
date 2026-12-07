import { STICKERS } from "@personal/client"
import { Pressable, Text, View } from "react-native"
import { useTheme } from "../theme/use-theme"
import { Sheet } from "../ui/sheet"
import { StickerIcon } from "./sticker-icon"

/** Choose a sticker (R1-7): the built-in set; the chosen one is placed with a tap on the page. */
export function StickerSheet({ open, onClose, value, onPick }: { open: boolean; onClose: () => void; value: string; onPick: (id: string) => void }) {
  const t = useTheme()
  return (
    <Sheet open={open} onClose={onClose} label="Stickers">
      <Text accessibilityRole="header" style={[t.type.title3, { color: t.color.ink }]}>
        Stickers
      </Text>
      <Text style={[t.type.meta, { color: t.color.inkMuted }]}>Pick one, then tap the page to place it. Use Select to move, resize or recolour it.</Text>
      <View accessibilityRole="radiogroup" accessibilityLabel="Sticker" style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        {STICKERS.map((s) => {
          const on = value === s.id
          return (
            <Pressable
              key={s.id}
              accessibilityRole="radio"
              accessibilityState={{ checked: on }}
              accessibilityLabel={s.label}
              onPress={() => {
                onPick(s.id)
                onClose()
              }}
              style={({ pressed }) => ({
                width: 72,
                alignItems: "center",
                gap: 4,
                paddingVertical: 8,
                paddingHorizontal: 4,
                borderRadius: t.radius.md,
                borderWidth: on ? 2 : 1,
                borderColor: on ? t.color.brandBlue : t.color.line,
                backgroundColor: pressed ? t.color.surfaceSunken : t.color.surface,
              })}
            >
              <StickerIcon id={s.id} size={32} />
              <Text numberOfLines={1} style={{ fontFamily: t.type.bodyStrong.fontFamily, fontSize: 11, lineHeight: 14, color: on ? t.color.textAccent : t.color.inkSecondary }}>
                {s.label}
              </Text>
            </Pressable>
          )
        })}
      </View>
    </Sheet>
  )
}
