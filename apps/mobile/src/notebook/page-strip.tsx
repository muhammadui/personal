import { pageSizeOf, tabLabel, type Stored } from "@personal/client"
import { Bookmark, Plus } from "lucide-react-native"
import { useEffect, useRef, type ComponentRef } from "react"
import { Image, Pressable, ScrollView, Text, View } from "react-native"
import { tokenColour } from "../theme/token-colour"
import { useTheme } from "../theme/use-theme"
import { Chip } from "../ui/chip"
import { THUMB_WIDTH } from "./page-thumbs"

type Props = {
  pages: readonly Stored<"note_pages">[]
  currentId: string | null
  thumbs: Map<string, string>
  bookmarkedOnly: boolean
  onBookmarkedOnly: (on: boolean) => void
  onSelect: (id: string) => void
  onAdd: () => void
  locked: boolean
}

/**
 * The page strip on the phone (R1-4): a row under the page with the Bookmarks filter, cached
 * thumbnails in page order with the number, bookmark and tab, and Add page. Reordering is in the
 * page menu (Move earlier / later). A locked notebook shows numbered blank pages.
 */
export function PageStrip({ pages, currentId, thumbs, bookmarkedOnly, onBookmarkedOnly, onSelect, onAdd, locked }: Props) {
  const t = useTheme()
  const scroller = useRef<ComponentRef<typeof ScrollView>>(null)
  const shown = pages.map((p, i) => ({ p, n: i + 1 })).filter(({ p }) => !bookmarkedOnly || p.bookmarked)
  const last = pageSizeOf(pages[pages.length - 1] ?? {})
  const at = shown.findIndex(({ p }) => p.id === currentId)

  // Keep the current page in view.
  useEffect(() => {
    if (at >= 0) scroller.current?.scrollTo({ x: Math.max(0, 110 + at * (THUMB_WIDTH + 10) - 120), animated: false })
  }, [at])

  return (
    <View accessibilityLabel="Page strip" style={{ borderTopWidth: 1, borderTopColor: t.color.line, backgroundColor: t.color.surface }}>
      <ScrollView ref={scroller} horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ alignItems: "center", gap: 10, paddingHorizontal: 12, paddingVertical: 8 }}>
        <Chip label="Bookmarks" on={bookmarkedOnly} onPress={() => onBookmarkedOnly(!bookmarkedOnly)} icon={(c) => <Bookmark size={14} strokeWidth={2} color={c} />} testID="bookmarks-filter" />
        {shown.map(({ p, n }) => {
          const size = pageSizeOf(p)
          const uri = locked ? undefined : thumbs.get(p.id)
          const current = p.id === currentId
          return (
            <Pressable
              key={p.id}
              accessibilityRole="button"
              accessibilityLabel={`Page ${n}${p.bookmarked ? ", bookmarked" : ""}${p.tab_colour ? `, ${(tabLabel(p.tab_colour) ?? "").toLowerCase()} tab` : ""}`}
              accessibilityState={{ selected: current }}
              testID={`page-thumb-${n}`}
              onPress={() => onSelect(p.id)}
              style={{
                width: THUMB_WIDTH,
                aspectRatio: size.width_pt / size.height_pt,
                borderRadius: t.radius.md,
                borderWidth: current ? 2 : 1,
                borderColor: current ? t.color.brandBlue : t.color.line,
                backgroundColor: t.color.surface,
                overflow: "hidden",
              }}
            >
              {uri ? <Image source={{ uri }} style={{ width: "100%", height: "100%" }} resizeMode="cover" /> : null}
              {p.tab_colour ? (
                <View style={{ position: "absolute", right: 0, top: 16, width: 6, height: 20, borderTopLeftRadius: t.radius.xs, borderBottomLeftRadius: t.radius.xs, backgroundColor: tokenColour(t.color, p.tab_colour) }} />
              ) : null}
              {p.bookmarked ? (
                <View style={{ position: "absolute", right: 4, top: 0 }}>
                  <Bookmark size={14} strokeWidth={2} color={t.color.brandBlue} fill={t.color.brandBlue} />
                </View>
              ) : null}
              <View style={{ position: "absolute", left: 4, bottom: 4, minWidth: 20, height: 18, paddingHorizontal: 4, borderRadius: t.radius.sm, backgroundColor: t.color.surface, alignItems: "center", justifyContent: "center" }}>
                <Text style={{ fontFamily: t.type.bodyStrong.fontFamily, fontSize: 11, lineHeight: 14, color: t.color.inkMuted }}>{n}</Text>
              </View>
            </Pressable>
          )
        })}
        {!bookmarkedOnly ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Add page"
            testID="add-page"
            onPress={onAdd}
            style={({ pressed }) => ({
              width: THUMB_WIDTH,
              aspectRatio: last.width_pt / last.height_pt,
              borderRadius: t.radius.md,
              borderWidth: 1,
              borderStyle: "dashed",
              borderColor: t.color.lineControl,
              alignItems: "center",
              justifyContent: "center",
              backgroundColor: pressed ? t.color.surfaceSunken : t.color.surface,
            })}
          >
            <Plus size={20} strokeWidth={2} color={t.color.textAccent} />
          </Pressable>
        ) : null}
        {bookmarkedOnly && shown.length === 0 ? <Text style={[t.type.meta, { color: t.color.inkMuted }]}>No bookmarked pages.</Text> : null}
      </ScrollView>
    </View>
  )
}
