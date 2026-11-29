import { addTag, normaliseTagName, tagNote, tagTask, tagsForNote, tagsForTask, untagNote, untagTask } from "@personal/client"
import { Check, Hash, Plus } from "lucide-react-native"
import { useState } from "react"
import { Pressable, Text } from "react-native"
import { useTags } from "../data/screen-hooks"
import { useLiveQuery } from "../data/use-live-query"
import { useSession } from "../session/session-provider"
import { useTheme } from "../theme/use-theme"
import { Button } from "../ui/button"
import { Field } from "../ui/field"
import { List } from "../ui/list"
import { Sheet } from "../ui/sheet"
import { TextField } from "../ui/text-field"

type Props = { open: boolean; onClose: () => void; kind: "note" | "task"; itemId: string }

/** Tag a note or task: tick existing tags, or type a new name and create it. Every tick saves at once. */
export function TagPickerSheet({ open, onClose, kind, itemId }: Props) {
  const t = useTheme()
  const { store } = useSession()
  const { tags } = useTags()
  const [query, setQuery] = useState("")
  const current = useLiveQuery(() => (kind === "note" ? tagsForNote(store.db, itemId) : tagsForTask(store.db, itemId)), [store, kind, itemId], [])
  const on = new Set(current.map((x) => x.id))
  const clean = normaliseTagName(query)
  const shown = clean ? tags.filter((x) => x.name.toLowerCase().includes(clean.toLowerCase())) : tags
  const exact = tags.find((x) => x.name.toLowerCase() === clean.toLowerCase())

  const add = (tagId: string) => (kind === "note" ? tagNote(store, itemId, tagId) : tagTask(store, itemId, tagId))
  const toggle = (tagId: string) => {
    const write = on.has(tagId) ? (kind === "note" ? untagNote(store, itemId, tagId) : untagTask(store, itemId, tagId)) : add(tagId)
    void write.catch((e: unknown) => console.error("Could not change tag", e))
  }
  const create = async () => {
    if (!clean) return
    try {
      await add(exact?.id ?? (await addTag(store, clean)))
      setQuery("")
    } catch (e) {
      console.error("Could not add tag", e)
    }
  }

  const row = { minHeight: 50, flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 12 } as const
  return (
    <Sheet open={open} onClose={onClose} label="Tags">
      <Text accessibilityRole="header" style={[t.type.title3, { color: t.color.ink }]}>
        Tags
      </Text>
      <Field label="Find or create a tag">
        <TextField testID="tag-query" accessibilityLabel="Find or create a tag" value={query} maxLength={100} placeholder="family" autoCapitalize="none" autoCorrect={false} returnKeyType="done" onChangeText={setQuery} onSubmitEditing={() => void create()} />
      </Field>
      <List>
        {clean && !exact ? (
          <Pressable accessibilityRole="button" accessibilityLabel={`Create tag ${clean}`} onPress={() => void create()} style={row}>
            <Plus size={20} strokeWidth={2} color={t.color.textAccent} />
            <Text numberOfLines={1} style={[t.type.bodyStrong, { color: t.color.textAccent }]}>
              Create #{clean}
            </Text>
          </Pressable>
        ) : null}
        {shown.map((x) => (
          <Pressable key={x.id} accessibilityRole="checkbox" accessibilityLabel={x.name} accessibilityState={{ checked: on.has(x.id) }} onPress={() => toggle(x.id)} style={row}>
            <Hash size={20} strokeWidth={2} color={t.color.inkMuted} />
            <Text numberOfLines={1} style={[t.type.bodyStrong, { flex: 1, fontFamily: t.type.meta.fontFamily, color: t.color.ink }]}>
              {x.name}
            </Text>
            {on.has(x.id) ? <Check size={20} strokeWidth={2} color={t.color.textAccent} /> : null}
          </Pressable>
        ))}
        {!clean && tags.length === 0 ? <Text style={[t.type.meta, { color: t.color.inkMuted, paddingHorizontal: 16, paddingVertical: 12 }]}>No tags yet. Type a name to create one.</Text> : null}
      </List>
      <Button label="Done" variant="secondary" size="xl" onPress={onClose} />
    </Sheet>
  )
}
