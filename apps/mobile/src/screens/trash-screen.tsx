import { relativeTime, restoreTrashItem, trashItems, type TrashItem } from "@personal/client"
import { BookOpen, FileText, Folder, Info, ListTodo, RotateCcw, SquareCheck, Trash2 } from "lucide-react-native"
import { Text, View } from "react-native"
import { useNow, useTimeZone } from "../data/screen-hooks"
import { useLiveQuery } from "../data/use-live-query"
import { useSession } from "../session/session-provider"
import { useTheme } from "../theme/use-theme"
import { BackHeader } from "../ui/back-header"
import { Banner } from "../ui/banner"
import { Button } from "../ui/button"
import { EmptyState } from "../ui/empty-state"
import { FadeIn } from "../ui/fade-in"
import { List } from "../ui/list"
import { Screen } from "../ui/screen"
import { useToast } from "../ui/toast-provider"

const KIND = { task: "Task", note: "Note", list: "List", folder: "Folder", page: "Page" } as const
const lower = (rel: string) => (rel === "Just now" || rel === "Yesterday" ? rel.toLowerCase() : rel)

/** PhoneTrash. Items are purged by the server after 30 days; there is no manual "empty" (as on the web). */
export function TrashScreen() {
  const t = useTheme()
  const { store } = useSession()
  const timeZone = useTimeZone()
  const now = useNow()
  const { showToast } = useToast()
  const items = useLiveQuery<TrashItem[] | null>(() => trashItems(store.db), [store], null)

  const restore = async (item: TrashItem) => {
    await restoreTrashItem(store, item)
    showToast({ message: `Restored “${item.title}”` })
  }
  const icon = (kind: TrashItem["kind"]) => {
    const p = { size: 18, strokeWidth: 2, color: t.color.inkMuted } as const
    return kind === "note" ? <FileText {...p} /> : kind === "page" ? <BookOpen {...p} /> : kind === "task" ? <SquareCheck {...p} /> : kind === "folder" ? <Folder {...p} /> : <ListTodo {...p} />
  }

  return (
    <Screen header={<BackHeader label="Back" />} testID="trash-screen">
      <FadeIn>
        <Text accessibilityRole="header" style={[t.type.title1, { color: t.color.ink }]}>
          Trash
        </Text>
      </FadeIn>
      <FadeIn index={1}>
        <Banner tone="info" light icon={(c) => <Info size={18} strokeWidth={2} color={c} />}>
          Items stay here for 30 days, then they're deleted for good.
        </Banner>
      </FadeIn>
      {items && items.length === 0 ? (
        <EmptyState icon={(c) => <Trash2 size={24} strokeWidth={2} color={c} />} title="Trash is empty">
          Deleted notes and tasks show up here.
        </EmptyState>
      ) : null}
      {items && items.length > 0 ? (
        <FadeIn index={2}>
          <List testID="trash-list">
            {items.map((item) => {
              const meta = `${KIND[item.kind]} · deleted ${lower(relativeTime(item.deletedAt, now, timeZone))}`
              return (
                <View key={`${item.kind}-${item.id}`} accessible={false} style={{ minHeight: 64, flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 8, paddingHorizontal: 12 }}>
                  <View style={{ width: 36, height: 36, borderRadius: t.radius.md, backgroundColor: t.color.surfaceSunken, alignItems: "center", justifyContent: "center" }}>{icon(item.kind)}</View>
                  <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
                    <Text numberOfLines={1} style={[t.type.bodyStrong, { color: t.color.ink }]}>
                      {item.title}
                    </Text>
                    <Text style={{ fontFamily: t.type.meta.fontFamily, fontSize: 12, lineHeight: 16, color: t.color.inkMuted }}>{meta}</Text>
                  </View>
                  <Button label="Restore" accessibilityLabel={`Restore ${item.title}`} variant="secondary" size="sm" icon={(c) => <RotateCcw size={14} strokeWidth={2} color={c} />} onPress={() => void restore(item)} />
                </View>
              )
            })}
          </List>
        </FadeIn>
      ) : null}
    </Screen>
  )
}
