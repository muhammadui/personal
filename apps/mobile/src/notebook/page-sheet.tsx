import { setBookmark, setPaper, setTabColour, WHITEBOARD_TEMPLATES, type Stored, type WhiteboardTemplateId } from "@personal/client"
import { ArrowDown, ArrowUp, Trash2 } from "lucide-react-native"
import { Pressable, Text, View } from "react-native"
import { useSession } from "../session/session-provider"
import { useTheme } from "../theme/use-theme"
import { Field } from "../ui/field"
import { Sheet } from "../ui/sheet"
import { Switch } from "../ui/switch"
import { PaperPicker } from "./paper-picker"
import { SheetRow } from "./sheet-row"
import { TabPicker } from "./tab-picker"

const I = { size: 20, strokeWidth: 2 } as const

type Props = {
  open: boolean
  onClose: () => void
  page: Stored<"note_pages">
  number: number
  count: number
  whiteboard: boolean
  onMoveEarlier: () => void
  onMoveLater: () => void
  onDelete: () => void
  /** Whiteboards: lay out a template where you are looking. */
  onTemplate?: (id: WhiteboardTemplateId) => void
}

/** The current page's menu (R1-3, R1-4, R1-7, R1-8): paper, tab, bookmark, move, delete; on a whiteboard, paper and templates. */
export function PageSheet({ open, onClose, page, number, count, whiteboard, onMoveEarlier, onMoveLater, onDelete, onTemplate }: Props) {
  const t = useTheme()
  const { store } = useSession()
  const report = (p: Promise<unknown>) => void p.catch((e: unknown) => console.error("Could not change the page", e))
  return (
    <Sheet open={open} onClose={onClose} label={whiteboard ? "Board" : `Page ${number}`} testID="page-sheet">
      <Text accessibilityRole="header" style={[t.type.title3, { color: t.color.ink }]}>
        {whiteboard ? "Board" : `Page ${number} of ${count}`}
      </Text>
      <Field label="Paper">
        <PaperPicker value={page.paper} onChange={(paper) => report(setPaper(store, page.id, { paper }))} label="Paper for this page" />
      </Field>
      {whiteboard && onTemplate ? (
        <Field label="Add a template" hint="Added in the middle of what you can see. Undo removes it.">
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            {WHITEBOARD_TEMPLATES.filter((x) => x.id !== "blank").map((x) => (
              <Pressable
                key={x.id}
                accessibilityRole="button"
                accessibilityLabel={`${x.label}. ${x.description}`}
                onPress={() => {
                  onTemplate(x.id)
                  onClose()
                }}
                style={({ pressed }) => ({ width: "48%", gap: 2, paddingVertical: 10, paddingHorizontal: 12, borderRadius: t.radius.md, borderWidth: 1, borderColor: t.color.line, backgroundColor: pressed ? t.color.surfaceSunken : t.color.surface })}
              >
                <Text style={[t.type.bodyStrong, { color: t.color.ink }]}>{x.label}</Text>
                <Text style={[t.type.meta, { fontSize: 12, lineHeight: 16, color: t.color.inkMuted }]}>{x.description}</Text>
              </Pressable>
            ))}
          </View>
        </Field>
      ) : null}
      {!whiteboard ? (
        <>
          <Field label="Tab" hint="A coloured tab shows on this page in the page strip.">
            <TabPicker value={page.tab_colour ?? null} onChange={(tab) => report(setTabColour(store, page.id, tab))} />
          </Field>
          <View style={{ minHeight: 56, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={[t.type.bodyStrong, { color: t.color.ink }]}>Bookmark</Text>
              <Text style={[t.type.meta, { fontSize: 12, lineHeight: 16, color: t.color.inkMuted }]}>Find this page again from the bookmarks filter.</Text>
            </View>
            <Switch checked={page.bookmarked} label="Bookmark this page" onChange={(on) => report(setBookmark(store, page.id, on))} />
          </View>
          <View>
            <SheetRow icon={(c) => <ArrowUp {...I} color={c} />} label="Move earlier" disabled={number <= 1} onPress={onMoveEarlier} />
            <SheetRow icon={(c) => <ArrowDown {...I} color={c} />} label="Move later" disabled={number >= count} onPress={onMoveLater} />
            <SheetRow icon={(c) => <Trash2 {...I} color={c} />} label="Delete page" detail={count <= 1 ? "A notebook keeps at least one page." : "It moves to Trash with its ink."} danger disabled={count <= 1} onPress={onDelete} />
          </View>
        </>
      ) : null}
    </Sheet>
  )
}
