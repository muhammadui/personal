import { addTask, completeTask, reopenTask, subtasks, type Stored } from "@personal/client"
import { useRouter } from "expo-router"
import { Plus } from "lucide-react-native"
import { useState } from "react"
import { Pressable, Text, TextInput, View } from "react-native"
import { useLiveQuery } from "../data/use-live-query"
import { useSession } from "../session/session-provider"
import { useTheme } from "../theme/use-theme"
import { Checkbox } from "../ui/checkbox"
import { haptic } from "../ui/haptics"
import { List } from "../ui/list"
import { SectionLabel } from "../ui/section-label"

/** PhoneTask subtasks: tick, open, and "Add subtask" inline. */
export function SubtaskList({ parent, timeZone }: { parent: Stored<"tasks">; timeZone: string }) {
  const t = useTheme()
  const router = useRouter()
  const { store } = useSession()
  const items = useLiveQuery(() => subtasks(store.db, parent.id), [store, parent.id], [] as Stored<"tasks">[])
  const [adding, setAdding] = useState(false)
  const [title, setTitle] = useState("")
  const doneCount = items.filter((s) => s.status === "done").length

  const add = async () => {
    if (!title.trim()) {
      setAdding(false)
      return
    }
    await addTask(store, { title, parentId: parent.id, listId: parent.list_id ?? null })
    setTitle("")
  }

  return (
    <View style={{ gap: 8 }}>
      <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "baseline" }}>
        <SectionLabel>Subtasks</SectionLabel>
        {items.length ? <Text style={{ fontFamily: t.type.meta.fontFamily, fontSize: 12, color: t.color.inkMuted }}>{`${doneCount} of ${items.length}`}</Text> : null}
      </View>
      <List testID="subtasks">
        {items.map((s) => {
          const done = s.status === "done"
          return (
            <View key={s.id} style={{ minHeight: 48, flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 4, paddingHorizontal: 12 }}>
              <Checkbox
                checked={done}
                label={done ? `Mark "${s.title}" not done` : `Mark "${s.title}" done`}
                onToggle={() => {
                  if (!done) haptic("success")
                  void (done ? reopenTask(store, s) : completeTask(store, s, timeZone))
                }}
              />
              <Pressable accessibilityRole="button" accessibilityLabel={`Open "${s.title || "Untitled"}"`} onPress={() => router.push(`/task/${s.id}`)} style={{ flex: 1, paddingVertical: 8 }}>
                <Text style={{ fontFamily: t.type.body.fontFamily, fontSize: 15, lineHeight: 22, color: done ? t.color.inkFaint : t.color.ink, textDecorationLine: done ? "line-through" : "none" }}>{s.title || "Untitled"}</Text>
              </Pressable>
            </View>
          )
        })}
        {adding ? (
          <View style={{ minHeight: 48, flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 12 }}>
            <Plus size={18} strokeWidth={2} color={t.color.inkFaint} />
            <TextInput
              testID="subtask-input"
              autoFocus
              accessibilityLabel="New subtask"
              placeholder="Subtask"
              placeholderTextColor={t.color.inkFaint}
      cursorColor={t.color.brandBlue}
      selectionColor={t.color.brandBlue}
              value={title}
              onChangeText={setTitle}
              returnKeyType="done"
              blurOnSubmit={false}
              onSubmitEditing={() => void add()}
              onBlur={() => {
                if (!title.trim()) setAdding(false)
              }}
              style={[t.type.body, { flex: 1, color: t.color.ink, paddingVertical: 8 }]}
            />
          </View>
        ) : (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Add subtask"
            testID="add-subtask"
            onPress={() => setAdding(true)}
            style={({ pressed }) => ({ minHeight: 48, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, backgroundColor: pressed ? t.color.surfaceSunken : "transparent" })}
          >
            <Plus size={18} strokeWidth={2} color={t.color.textAccent} />
            <Text style={{ fontFamily: t.type.bodyStrong.fontFamily, fontSize: 14, color: t.color.textAccent }}>Add subtask</Text>
          </Pressable>
        )}
      </List>
    </View>
  )
}
