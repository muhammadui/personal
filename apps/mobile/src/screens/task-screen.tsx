import type { Task } from "@personal/core"
import {
  activeReminderFor,
  completeTask,
  dateLabel,
  deleteTask,
  dueLabel,
  reminderChoiceFor,
  reopenTask,
  repeatShort,
  saveTaskDue,
  setTaskRepeat,
  tagsForTask,
  toInputValues,
  type Stored,
} from "@personal/client"
import { useRouter } from "expo-router"
import { Bell, CalendarDays, ChevronLeft, Flag, Hash, List as ListIcon, Repeat, SignalHigh, Trash2 } from "lucide-react-native"
import { useState } from "react"
import { Text, View } from "react-native"
import { useLists, useNow, useTimeZone } from "../data/screen-hooks"
import { useLiveQuery } from "../data/use-live-query"
import { DueSheet } from "../pickers/due-sheet"
import { OptionSheet } from "../pickers/option-sheet"
import { RepeatSheet } from "../pickers/repeat-sheet"
import { TagPickerSheet } from "../pickers/tag-picker-sheet"
import { useSession } from "../session/session-provider"
import { EditableText } from "../tasks/editable-text"
import { SubtaskList } from "../tasks/subtask-list"
import { useTheme } from "../theme/use-theme"
import { BackHeader } from "../ui/back-header"
import { Badge } from "../ui/badge"
import { Button } from "../ui/button"
import { Checkbox } from "../ui/checkbox"
import { FadeIn } from "../ui/fade-in"
import { haptic } from "../ui/haptics"
import { IconButton } from "../ui/icon-button"
import { List } from "../ui/list"
import { ListDot } from "../ui/list-dot"
import { RowButton } from "../ui/row-button"
import { Screen } from "../ui/screen"
import { Switch } from "../ui/switch"
import { useToast } from "../ui/toast-provider"

const PRIORITIES: { value: Task["priority"]; label: string }[] = [
  { value: "none", label: "None" },
  { value: "low", label: "Low" },
  { value: "medium", label: "Medium" },
  { value: "high", label: "High" },
]
const I = { size: 20, strokeWidth: 2 } as const

type Picker = null | "due" | "repeat" | "priority" | "list" | "tags"

/** PhoneTask: the full-screen task detail. Every change saves at once through the shared actions. */
export function TaskScreen({ taskId }: { taskId: string }) {
  const t = useTheme()
  const router = useRouter()
  const { store } = useSession()
  const timeZone = useTimeZone()
  const now = useNow()
  const { lists } = useLists()
  const { showToast } = useToast()
  const [picker, setPicker] = useState<Picker>(null)
  const task = useLiveQuery<Stored<"tasks"> | null | undefined>(async () => (await store.db.tasks.get(taskId)) ?? null, [store, taskId], undefined)
  const reminder = useLiveQuery(() => activeReminderFor(store.db, taskId), [store, taskId], undefined)
  const tags = useLiveQuery(() => tagsForTask(store.db, taskId), [store, taskId], [] as Stored<"tags">[])
  const current = task && !task.deleted_at ? task : null
  const inbox = lists.find((l) => l.is_inbox)
  const list = current ? (lists.find((l) => l.id === current.list_id) ?? inbox) : undefined

  const save = (p: Promise<unknown>) => void p.catch((e: unknown) => console.error("Could not save task", e))
  const update = (fields: Partial<Task>) => {
    if (current) save(store.update("tasks", current.id, fields))
  }

  if (!current) {
    return (
      <Screen background="surface" header={<BackHeader label="Back" />}>
        <Text style={[t.type.meta, { color: t.color.inkMuted }]}>{task === undefined ? "Loading…" : "This task was deleted."}</Text>
      </Screen>
    )
  }

  const done = current.status === "done"
  const choice = reminderChoiceFor(current.due_at, reminder?.fire_at)
  const reminderText = !reminder ? "None" : choice === "at" ? "At due time" : choice === "15" ? "15 min before" : choice === "60" ? "1 hour before" : dueLabel(reminder.fire_at, true, now, timeZone)
  const priorityValue = current.priority === "high" ? <Badge tone="warn">HIGH</Badge> : current.priority === "medium" ? <Badge tone="accent">MEDIUM</Badge> : current.priority === "low" ? "Low" : "None"

  const remove = async () => {
    haptic("warning")
    await deleteTask(store, current)
    router.back()
    showToast({ message: "Moved to Trash", actionLabel: "Undo", onAction: () => void store.restore("tasks", current.id) })
  }

  return (
    <Screen
      background="surface"
      testID="task-screen"
      header={
        <BackHeader
          label="Back"
          actions={current.parent_id ? <IconButton plain label="Back to parent task" onPress={() => router.replace(`/task/${current.parent_id}`)} icon={(c) => <ChevronLeft {...I} color={c} />} /> : undefined}
        />
      }
    >
      <FadeIn>
        <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 12 }}>
          <View style={{ marginTop: 6 }}>
            <Checkbox
              checked={done}
              label={done ? "Mark not done" : "Mark done"}
              onToggle={() => {
                if (!done) haptic("success")
                save(done ? reopenTask(store, current) : completeTask(store, current, timeZone))
              }}
            />
          </View>
          <EditableText key={current.id} testID="task-title" label="Title" value={current.title} placeholder="Task" onCommit={(title) => update({ title: title.trim() })} style={[t.type.title2, { flex: 1, color: done ? t.color.inkFaint : t.color.ink }]} />
        </View>
      </FadeIn>
      <FadeIn index={1}>
        <EditableText
          key={`${current.id}-notes`}
          testID="task-notes"
          label="Notes"
          multiline
          value={current.notes ?? ""}
          placeholder="Notes"
          onCommit={(notes) => update({ notes: notes.trim() ? notes : null })}
          style={[t.type.body, { minHeight: 72, borderWidth: 1, borderColor: t.color.line, borderRadius: t.radius.md, paddingHorizontal: 14, paddingVertical: 12, color: t.color.inkSecondary, backgroundColor: t.color.canvas }]}
        />
      </FadeIn>
      <FadeIn index={2}>
        <List>
          <RowButton testID="row-due" icon={(c) => <CalendarDays {...I} color={c} />} label="Due" value={current.due_at ? dueLabel(current.due_at, current.due_has_time, now, timeZone) : "None"} onPress={() => setPicker("due")} />
          <RowButton testID="row-reminder" icon={(c) => <Bell {...I} color={c} />} label="Reminder" value={reminderText} onPress={() => setPicker("due")} />
          <RowButton testID="row-repeat" icon={(c) => <Repeat {...I} color={c} />} label="Repeat" value={repeatShort(current.recurrence_rule)} onPress={() => setPicker("repeat")} />
          <RowButton testID="row-priority" icon={(c) => <SignalHigh {...I} color={c} />} label="Priority" value={priorityValue} valueLabel={current.priority === "none" ? "None" : current.priority} onPress={() => setPicker("priority")} />
          {!current.parent_id ? (
            <RowButton
              testID="row-list"
              icon={(c) => <ListIcon {...I} color={c} />}
              label="List"
              valueLabel={list?.name ?? "Inbox"}
              value={
                <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                  <ListDot colour={list?.colour} inbox={list?.is_inbox ?? true} />
                  <Text style={[t.type.meta, { color: t.color.inkSecondary }]}>{list?.name ?? "Inbox"}</Text>
                </View>
              }
              onPress={() => setPicker("list")}
            />
          ) : null}
          <RowButton
            testID="row-tags"
            icon={(c) => <Hash {...I} color={c} />}
            label="Tags"
            valueLabel={tags.length ? tags.map((x) => x.name).join(", ") : "None"}
            value={tags.length ? <Text style={[t.type.meta, { color: t.color.textAccent }]}>{tags.map((x) => `#${x.name}`).join(" ")}</Text> : "None"}
            onPress={() => setPicker("tags")}
          />
          <View style={{ minHeight: 52, flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 12 }}>
            <Flag {...I} color={t.color.inkMuted} />
            <Text style={[t.type.bodyStrong, { flex: 1, fontFamily: t.type.meta.fontFamily, color: t.color.ink }]}>Flagged</Text>
            <Switch label="Flagged" testID="flag-switch" checked={current.flagged} onChange={(flagged) => update({ flagged })} />
          </View>
        </List>
      </FadeIn>
      {!current.parent_id ? (
        <FadeIn index={3}>
          <SubtaskList parent={current} timeZone={timeZone} />
        </FadeIn>
      ) : null}
      <View style={{ flex: 1 }} />
      <Text style={{ fontFamily: t.type.meta.fontFamily, fontSize: 12, lineHeight: 16, color: t.color.inkMuted, textAlign: "center" }}>
        {done && current.completed_at ? `Completed ${dateLabel(current.completed_at, now, timeZone)}` : `Created ${dateLabel(current.created_at, now, timeZone)} · edited ${dateLabel(current.updated_at, now, timeZone)}`}
      </Text>
      <Button label="Delete" testID="delete-task" variant="ghost" tone="danger" icon={(c) => <Trash2 size={16} strokeWidth={2} color={c} />} onPress={() => void remove()} />

      {picker === "due" ? (
        <DueSheet
          open
          onClose={() => setPicker(null)}
          timeZone={timeZone}
          initial={{ dueAt: current.due_at ?? null, hasTime: current.due_has_time, reminder: choice === "custom" ? "at" : choice }}
          onSave={(v) => save(saveTaskDue(store, current, v, timeZone))}
        />
      ) : null}
      {picker === "repeat" ? (
        <RepeatSheet
          open
          onClose={() => setPicker(null)}
          rule={current.recurrence_rule ?? null}
          dueDay={current.due_at ? Number(toInputValues(current.due_at, timeZone).date.slice(8)) : null}
          onChange={(rule) => save(setTaskRepeat(store, current, rule, new Date(), timeZone))}
        />
      ) : null}
      {picker === "tags" ? <TagPickerSheet open onClose={() => setPicker(null)} kind="task" itemId={current.id} /> : null}
      {picker === "priority" ? <OptionSheet open onClose={() => setPicker(null)} title="Priority" value={current.priority} options={PRIORITIES} onPick={(priority) => update({ priority })} /> : null}
      {picker === "list" ? (
        <OptionSheet
          open
          onClose={() => setPicker(null)}
          title="List"
          value={list?.id ?? ""}
          options={lists.map((l) => ({ value: l.id, label: l.name, leading: <ListDot colour={l.colour} inbox={l.is_inbox} size={12} /> }))}
          onPick={(id) => update({ list_id: id })}
        />
      ) : null}
    </Screen>
  )
}
