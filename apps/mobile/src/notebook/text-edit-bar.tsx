import { itemText, setItemText, updateItem, type OpenDoc, type RenderItem } from "@personal/client"
import { UNITS_PER_PT } from "@personal/core"
import { useTypeface } from "@shopify/react-native-skia"
import { useEffect, useMemo, useRef, useState } from "react"
import { TextInput, View } from "react-native"
import { fontAssets } from "../theme/fonts"
import { useTheme } from "../theme/use-theme"
import { Button } from "../ui/button"
import { makeItemFonts, textHeightPt } from "./skia-page"

type Props = {
  doc: OpenDoc["doc"]
  item: RenderItem
  /** The item as the page has it now (its size changes as text is typed). */
  latest: () => RenderItem | undefined
  /** Editing ended (Done or Back); `empty` when no text is left. */
  onDone: (empty: boolean) => void
}

/**
 * Typing into a sticky note or text box on the phone: a field docked above the keyboard, with the
 * text appearing on the page as it is typed. Each change is written to the item's Y.Text as the
 * smallest edit (as on the web), so typing on two devices merges letter by letter. A text box
 * grows to fit its text.
 */
export function TextEditBar({ doc, item, latest, onDone }: Props) {
  const t = useTheme()
  const typeface = useTypeface(fontAssets.PlusJakartaSans_500Medium)
  const fonts = useMemo(() => makeItemFonts(typeface), [typeface])
  const [draft, setDraft] = useState(() => itemText(doc, item.key) ?? "")
  const written = useRef(draft)

  // Someone else typed in this item (another device): show it.
  useEffect(() => {
    const onUpdate = () => {
      const live = itemText(doc, item.key) ?? ""
      if (live !== written.current) {
        written.current = live
        setDraft(live)
      }
    }
    doc.on("update", onUpdate)
    return () => doc.off("update", onUpdate)
  }, [doc, item.key])

  const change = (v: string) => {
    setDraft(v)
    written.current = v
    setItemText(doc, item.key, v)
    const it = latest() ?? item
    if (it.t !== "text") return
    const need = textHeightPt(it, v, fonts)
    if (need !== null && need * UNITS_PER_PT > it.h + UNITS_PER_PT) updateItem(doc, it.key, { h: Math.ceil(need * UNITS_PER_PT) })
  }

  return (
    <View style={{ flexDirection: "row", alignItems: "flex-end", gap: 8, paddingHorizontal: 12, paddingVertical: 8, borderTopWidth: 1, borderTopColor: t.color.line, backgroundColor: t.color.surface }}>
      <TextInput
        accessibilityLabel={item.t === "sticky" ? "Sticky note text" : "Text box"}
        testID="item-text"
        autoFocus
        multiline
        value={draft}
        maxLength={10_000}
        placeholder={item.t === "sticky" ? "Write a note" : "Type here"}
        placeholderTextColor={t.color.inkFaint}
        cursorColor={t.color.brandBlue}
        selectionColor={t.color.brandBlue}
        onChangeText={change}
        style={[t.type.body, { flex: 1, maxHeight: 120, minHeight: 44, paddingHorizontal: 12, paddingVertical: 10, borderRadius: t.radius.md, borderWidth: 2, borderColor: t.color.brandBlue, color: t.color.ink }]}
      />
      <Button label="Done" size="lg" onPress={() => onDone(draft.trim() === "")} testID="item-text-done" />
    </View>
  )
}
