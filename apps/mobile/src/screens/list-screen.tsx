import { deleteList, listTasks, type Stored } from "@personal/client"
import { useRouter } from "expo-router"
import { ListTodo, MoreHorizontal, Pencil, Trash2 } from "lucide-react-native"
import { useState } from "react"
import { Alert, Text, View } from "react-native"
import { useNow, useTimeZone } from "../data/screen-hooks"
import { useLiveQuery } from "../data/use-live-query"
import { NameColourSheet } from "../lists/name-colour-sheet"
import { useSession } from "../session/session-provider"
import { useQuickAdd } from "../shell/quick-add-provider"
import { TaskList } from "../tasks/task-list"
import { useTheme } from "../theme/use-theme"
import { BackHeader } from "../ui/back-header"
import { Button } from "../ui/button"
import { EmptyState } from "../ui/empty-state"
import { FadeIn } from "../ui/fade-in"
import { haptic } from "../ui/haptics"
import { IconButton } from "../ui/icon-button"
import { List } from "../ui/list"
import { ListDot } from "../ui/list-dot"
import { RowButton } from "../ui/row-button"
import { Screen } from "../ui/screen"
import { Sheet } from "../ui/sheet"
import { useToast } from "../ui/toast-provider"

/** One task list: its open tasks, with Rename and Delete for lists other than the Inbox. */
export function ListScreen({ listId }: { listId: string }) {
  const t = useTheme()
  const router = useRouter()
  const { store } = useSession()
  const timeZone = useTimeZone()
  const now = useNow()
  const { showToast } = useToast()
  const { openQuickAdd } = useQuickAdd()
  const [menu, setMenu] = useState(false)
  const [renaming, setRenaming] = useState(false)
  const list = useLiveQuery<Stored<"lists"> | null | undefined>(async () => (await store.db.lists.get(listId)) ?? null, [store, listId], undefined)
  const tasks = useLiveQuery(async () => (list && !list.deleted_at ? listTasks(store.db, list.id, list.is_inbox) : null), [store, list?.id, list?.is_inbox, list?.deleted_at], null)

  if (list === undefined) return <Screen header={<BackHeader label="Lists" />}>{null}</Screen>
  if (list === null || list.deleted_at) {
    return (
      <Screen header={<BackHeader label="Lists" />}>
        <EmptyState icon={(c) => <ListTodo size={24} strokeWidth={2} color={c} />} title="This list was deleted">
          Restore it from Trash if you need it back.
        </EmptyState>
      </Screen>
    )
  }

  const confirmDelete = () => {
    setMenu(false)
    haptic("warning")
    Alert.alert(`Delete "${list.name}"?`, "The list and its tasks move to Trash. You can restore them for 30 days.", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete list",
        style: "destructive",
        onPress: () =>
          void deleteList(store, list.id).then(() => {
            showToast({ message: "List moved to Trash" })
            router.back()
          }),
      },
    ])
  }

  return (
    <Screen
      testID="list-screen"
      header={
        <BackHeader
          label="Lists"
          actions={!list.is_inbox ? <IconButton plain label="List actions" onPress={() => setMenu(true)} icon={(c) => <MoreHorizontal size={20} strokeWidth={2} color={c} />} /> : undefined}
        />
      }
    >
      <FadeIn>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
          <ListDot colour={list.colour} inbox={list.is_inbox} size={12} />
          <Text accessibilityRole="header" numberOfLines={1} style={[t.type.title1, { flex: 1, color: t.color.ink }]}>
            {list.name}
          </Text>
        </View>
      </FadeIn>
      {tasks && tasks.length === 0 ? (
        <EmptyState icon={(c) => <ListTodo size={24} strokeWidth={2} color={c} />} title={`${list.name} is empty`} action={<Button label="Add task" variant="secondary" size="sm" onPress={() => openQuickAdd("task")} />}>
          Add a task here, or move one in from Inbox.
        </EmptyState>
      ) : null}
      {tasks && tasks.length > 0 ? <TaskList tasks={tasks} now={now} timeZone={timeZone} /> : null}
      <Sheet open={menu} onClose={() => setMenu(false)} label="List actions">
        <Text accessibilityRole="header" style={[t.type.title3, { color: t.color.ink }]}>
          {list.name}
        </Text>
        <List>
          <RowButton
            label="Rename"
            chevron={false}
            icon={(c) => <Pencil size={20} strokeWidth={2} color={c} />}
            onPress={() => {
              setMenu(false)
              setRenaming(true)
            }}
          />
          <RowButton label="Delete list" danger chevron={false} icon={(c) => <Trash2 size={20} strokeWidth={2} color={c} />} onPress={confirmDelete} />
        </List>
      </Sheet>
      <NameColourSheet
        open={renaming}
        onClose={() => setRenaming(false)}
        title="Rename list"
        submitLabel="Save"
        initialName={list.name}
        initialColour={list.colour}
        onSubmit={async (name, colour) => {
          await store.update("lists", list.id, { name, colour })
        }}
      />
    </Screen>
  )
}
