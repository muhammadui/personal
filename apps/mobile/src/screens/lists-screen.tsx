import { addFolder, addList, listColourToken } from "@personal/client"
import { useRouter } from "expo-router"
import { ChevronRight, Folder, Plus } from "lucide-react-native"
import { useState } from "react"
import { Pressable, Text, View } from "react-native"
import { useFolders, useLists } from "../data/screen-hooks"
import { NameColourSheet } from "../lists/name-colour-sheet"
import { useSession } from "../session/session-provider"
import { tokenColour } from "../theme/token-colour"
import { useTheme } from "../theme/use-theme"
import { BackHeader } from "../ui/back-header"
import { Button } from "../ui/button"
import { FadeIn } from "../ui/fade-in"
import { List } from "../ui/list"
import { ListDot } from "../ui/list-dot"
import { Screen } from "../ui/screen"
import { SectionLabel } from "../ui/section-label"

/** PhoneLists: task lists and note folders (nested), each with counts and a "New" button. */
export function ListsScreen() {
  const t = useTheme()
  const router = useRouter()
  const { store } = useSession()
  const { lists } = useLists()
  const { tree } = useFolders()
  const [creating, setCreating] = useState<null | "list" | "folder">(null)

  const row = (key: string, label: string, count: number, leading: React.ReactNode, onPress: () => void, depth = 0) => (
    <Pressable
      key={key}
      accessibilityRole="button"
      accessibilityLabel={count ? `${label}, ${count}` : label}
      onPress={onPress}
      style={({ pressed }) => ({ minHeight: 52, flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 8, paddingRight: 12, paddingLeft: 12 + Math.min(depth, 4) * 28, backgroundColor: pressed ? t.color.surfaceSunken : "transparent" })}
    >
      {leading}
      <Text numberOfLines={1} style={[t.type.bodyStrong, { flex: 1, fontFamily: t.type.meta.fontFamily, color: t.color.ink }]}>
        {label}
      </Text>
      {count ? <Text style={[t.type.meta, { color: t.color.inkMuted }]}>{count}</Text> : null}
      <ChevronRight size={18} strokeWidth={2} color={t.color.inkFaint} />
    </Pressable>
  )

  return (
    <Screen header={<BackHeader label="Back" />} testID="lists-screen">
      <FadeIn>
        <Text accessibilityRole="header" style={[t.type.title1, { color: t.color.ink }]}>
          Lists and folders
        </Text>
      </FadeIn>
      <FadeIn index={1}>
        <View style={{ gap: 8 }}>
          <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
            <SectionLabel>Task lists</SectionLabel>
            <Button label="New list" testID="new-list" variant="ghost" size="sm" icon={(c) => <Plus size={16} strokeWidth={2} color={c} />} onPress={() => setCreating("list")} />
          </View>
          <List testID="task-lists">{lists.map((l) => row(l.id, l.name, l.openCount, <ListDot colour={l.colour} inbox={l.is_inbox} size={12} />, () => router.push(`/lists/${l.id}`)))}</List>
        </View>
      </FadeIn>
      <FadeIn index={2}>
        <View style={{ gap: 8 }}>
          <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
            <SectionLabel>Note folders</SectionLabel>
            <Button label="New folder" variant="ghost" size="sm" icon={(c) => <Plus size={16} strokeWidth={2} color={c} />} onPress={() => setCreating("folder")} />
          </View>
          {tree.length === 0 ? (
            <Text style={[t.type.meta, { color: t.color.inkMuted }]}>No folders yet. Folders keep notes together, and can sit inside other folders.</Text>
          ) : (
            <List>
              {tree.map((n) =>
                row(
                  n.folder.id,
                  n.folder.name,
                  n.count,
                  <Folder size={20} strokeWidth={2} color={tokenColour(t.color, listColourToken(n.folder.colour))} />,
                  () => router.navigate({ pathname: "/notes", params: { folder: n.folder.id } }),
                  n.depth,
                ),
              )}
            </List>
          )}
        </View>
      </FadeIn>
      <NameColourSheet
        open={creating === "list"}
        onClose={() => setCreating(null)}
        title="New list"
        submitLabel="Create list"
        onSubmit={async (name, colour) => {
          const id = await addList(store, name)
          await store.update("lists", id, { colour })
          router.push(`/lists/${id}`)
        }}
      />
      <NameColourSheet
        open={creating === "folder"}
        onClose={() => setCreating(null)}
        title="New folder"
        submitLabel="Create folder"
        onSubmit={async (name, colour) => {
          const id = await addFolder(store, name, { colour })
          router.navigate({ pathname: "/notes", params: { folder: id } })
        }}
      />
    </Screen>
  )
}
