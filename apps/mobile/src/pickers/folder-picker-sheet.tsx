import { Check, Folder, FolderX } from "lucide-react-native"
import type { ReactNode } from "react"
import { Pressable, ScrollView, Text } from "react-native"
import { useFolders } from "../data/screen-hooks"
import { useTheme } from "../theme/use-theme"
import { List } from "../ui/list"
import { Sheet } from "../ui/sheet"

type Props = {
  open: boolean
  onClose: () => void
  title: string
  /** The current folder, or null for none. */
  value: string | null
  noneLabel: string
  onPick: (folderId: string | null) => void
}

/** Pick a folder from the tree, as on the web (folder-picker-sheet.tsx). Picking closes it. */
export function FolderPickerSheet({ open, onClose, title, value, noneLabel, onPick }: Props) {
  const t = useTheme()
  const { tree } = useFolders()
  const pick = (id: string | null) => {
    onPick(id)
    onClose()
  }
  const choice = (key: string, on: boolean, depth: number, icon: ReactNode, label: string, id: string | null) => (
    <Pressable
      key={key}
      accessibilityRole="radio"
      accessibilityLabel={label}
      accessibilityState={{ checked: on }}
      onPress={() => pick(id)}
      style={({ pressed }) => ({ minHeight: 50, flexDirection: "row", alignItems: "center", gap: 12, paddingLeft: 12 + depth * 28, paddingRight: 12, backgroundColor: pressed ? t.color.surfaceSunken : "transparent" })}
    >
      {icon}
      <Text numberOfLines={1} style={[t.type.bodyStrong, { flex: 1, color: t.color.ink }]}>
        {label}
      </Text>
      {on ? <Check size={20} strokeWidth={2} color={t.color.textAccent} /> : null}
    </Pressable>
  )
  return (
    <Sheet open={open} onClose={onClose} label={title}>
      <Text accessibilityRole="header" style={[t.type.title3, { color: t.color.ink }]}>
        {title}
      </Text>
      <ScrollView style={{ maxHeight: 420 }}>
        <List>
          {choice("none", value === null, 0, <FolderX size={20} strokeWidth={2} color={t.color.inkMuted} />, noneLabel, null)}
          {tree.map((n) => choice(n.folder.id, value === n.folder.id, n.depth, <Folder size={20} strokeWidth={2} color={t.color.inkMuted} />, n.folder.name, n.folder.id))}
        </List>
      </ScrollView>
    </Sheet>
  )
}
