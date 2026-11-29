import { parseQuickAdd, type Task } from "@personal/core"
import {
  addStandaloneReminder,
  draftProblem,
  draftToInput,
  dueLabel,
  firstLine,
  newDraft,
  quickAddNote,
  quickAddTask,
  repeatShort,
  timeLabel,
  type ReminderChoice,
  type ReminderDraft,
} from "@personal/client"
import { usePathname, useRouter } from "expo-router"
import { CalendarDays, Repeat, SignalHigh } from "lucide-react-native"
import { useState } from "react"
import { Text, TextInput, View } from "react-native"
import { useLists, useTimeZone } from "../data/screen-hooks"
import { OptionSheet } from "../pickers/option-sheet"
import { RepeatSheet } from "../pickers/repeat-sheet"
import { ReminderForm } from "../reminders/reminder-form"
import { useSession } from "../session/session-provider"
import { useTheme } from "../theme/use-theme"
import { Button } from "../ui/button"
import { Chip } from "../ui/chip"
import { FadeIn } from "../ui/fade-in"
import { haptic } from "../ui/haptics"
import { List } from "../ui/list"
import { RowButton } from "../ui/row-button"
import { SectionLabel } from "../ui/section-label"
import { SegmentedControl } from "../ui/segmented-control"
import { Sheet } from "../ui/sheet"
import { useToast } from "../ui/toast-provider"
import { useFocusOnOpen } from "../ui/use-focus-on-open"

export type QuickAddKind = "task" | "note" | "reminder"

const PRIORITIES: { value: Task["priority"]; label: string }[] = [
  { value: "none", label: "None" },
  { value: "low", label: "Low" },
  { value: "medium", label: "Medium" },
  { value: "high", label: "High" },
]
const KINDS: { value: QuickAddKind; label: string }[] = [
  { value: "task", label: "Task" },
  { value: "note", label: "Note" },
  { value: "reminder", label: "Reminder" },
]

type Props = { open: boolean; initialKind: QuickAddKind; onClose: () => void }

/**
 * PhoneCapture: add a task (the shared natural-language parser reads dates and times as you
 * type), a note, or a standalone reminder. Saved on this phone at once, even offline.
 */
export function QuickAddSheet({ open, initialKind, onClose }: Props) {
  const t = useTheme()
  const router = useRouter()
  const pathname = usePathname()
  const { store } = useSession()
  const timeZone = useTimeZone()
  const { showToast } = useToast()
  const { lists } = useLists()
  const [kind, setKind] = useState<QuickAddKind>(initialKind)
  const [text, setText] = useState("")
  const [reminder, setReminder] = useState<ReminderChoice>("none")
  const [rule, setRule] = useState<string | null>(null)
  const [priority, setPriority] = useState<Task["priority"]>("none")
  const [picker, setPicker] = useState<null | "repeat" | "priority">(null)
  const [draft, setDraft] = useState<ReminderDraft>(() => newDraft(new Date(), timeZone))
  const [busy, setBusy] = useState(false)
  const inputRef = useFocusOnOpen(open && kind !== "reminder")

  const now = new Date()
  const parsed = text.trim() ? parseQuickAdd(text, now, timeZone) : null
  const listMatch = /^\/lists\/([^/]+)$/.exec(pathname)
  const listId = listMatch ? (listMatch[1] ?? null) : null
  const listName = (listId ? lists.find((l) => l.id === listId) : lists.find((l) => l.is_inbox))?.name ?? "Inbox"
  const reminderProblem = kind === "reminder" ? draftProblem(draft, now, timeZone) : null

  const pickKind = (next: QuickAddKind) => {
    // Text typed as a task carries over as the reminder's title.
    if (next === "reminder" && !draft.title.trim() && text.trim()) setDraft({ ...draft, title: firstLine(text) })
    setKind(next)
  }

  const save = async () => {
    if (busy) return
    setBusy(true)
    try {
      if (kind === "reminder") {
        const input = draftToInput(draft, timeZone)
        if (!input || reminderProblem) return
        haptic("success")
        await addStandaloneReminder(store, input)
        onClose()
        showToast({ message: "Reminder added" })
        return
      }
      if (kind === "note") {
        haptic("success")
        const id = await quickAddNote(store, text)
        onClose()
        router.push(`/note/${id}`)
        return
      }
      if (!parsed) return
      haptic("success")
      await quickAddTask(store, { text, listId, dueTodayByDefault: pathname === "/today", rule, priority, reminder, now, timeZone })
      onClose()
    } catch (e) {
      console.error("Quick add failed", e)
      haptic("error")
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <Sheet open={open} onClose={onClose} label="Quick add" gap={18} testID="quick-add">
        <SegmentedControl label="Type" value={kind} options={KINDS} onChange={pickKind} />
        {kind === "reminder" ? (
          <ReminderForm value={draft} onChange={setDraft} timeZone={timeZone} now={now} autoFocus />
        ) : (
          <View style={{ gap: 8 }}>
            <TextInput
              ref={inputRef}
              testID="quick-add-input"
              accessibilityLabel={kind === "task" ? "What do you need to do?" : "Start your note"}
              multiline
              value={text}
              onChangeText={setText}
              blurOnSubmit={kind === "task"}
              onSubmitEditing={kind === "task" ? () => void save() : undefined}
              returnKeyType={kind === "task" ? "done" : "default"}
              placeholder={kind === "task" ? "Call mum tomorrow 6pm" : "Start writing"}
              placeholderTextColor={t.color.inkFaint}
      cursorColor={t.color.brandBlue}
      selectionColor={t.color.brandBlue}
              style={{ fontFamily: t.type.title3.fontFamily, fontSize: 22, lineHeight: 32, minHeight: 64, color: t.color.ink, padding: 0, textAlignVertical: "top" }}
            />
            {kind === "task" ? (
              <FadeIn key={parsed?.dueAt ?? "none"}>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                  <CalendarDays size={16} strokeWidth={2} color={t.color.inkMuted} />
                  <Text testID="quick-add-parsed" style={[t.type.meta, { color: t.color.inkMuted }]}>
                    {parsed?.dueAt ? `${dueLabel(parsed.dueAt, parsed.dueHasTime, now, timeZone)} · list ${listName}` : `No date · list ${listName}`}
                  </Text>
                </View>
              </FadeIn>
            ) : null}
          </View>
        )}
        {kind === "task" && parsed?.dueAt && parsed.dueHasTime ? (
          <View style={{ gap: 10 }}>
            <SectionLabel>Remind me</SectionLabel>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
              <Chip label={`At ${timeLabel(parsed.dueAt, timeZone)}`} on={reminder === "at"} onPress={() => setReminder(reminder === "at" ? "none" : "at")} />
              <Chip label="15 min before" on={reminder === "15"} onPress={() => setReminder(reminder === "15" ? "none" : "15")} />
              <Chip label="1 hour before" on={reminder === "60"} onPress={() => setReminder(reminder === "60" ? "none" : "60")} />
            </View>
          </View>
        ) : null}
        {kind === "task" ? (
          <List>
            <RowButton icon={(c) => <Repeat size={20} strokeWidth={2} color={c} />} label="Repeat" value={repeatShort(rule)} onPress={() => setPicker("repeat")} />
            <RowButton icon={(c) => <SignalHigh size={20} strokeWidth={2} color={c} />} label="Priority" value={PRIORITIES.find((p) => p.value === priority)?.label ?? "None"} onPress={() => setPicker("priority")} />
          </List>
        ) : null}
        <View style={{ flexDirection: "row", gap: 10 }}>
          <Button label="Cancel" variant="secondary" size="xl" style={{ flex: 1 }} onPress={onClose} />
          <Button
            label={kind === "task" ? "Add task" : kind === "note" ? "Add note" : "Add reminder"}
            testID="quick-add-save"
            size="xl"
            style={{ flex: 2 }}
            busy={busy}
            disabled={(kind === "task" && !parsed) || reminderProblem !== null}
            onPress={() => void save()}
          />
        </View>
        <Text style={{ fontFamily: t.type.meta.fontFamily, fontSize: 12, lineHeight: 16, color: t.color.inkMuted, textAlign: "center" }}>Saved on this phone instantly, even offline.</Text>
      </Sheet>
      {picker === "repeat" ? <RepeatSheet open onClose={() => setPicker(null)} rule={rule} dueDay={null} onChange={setRule} /> : null}
      {picker === "priority" ? <OptionSheet open onClose={() => setPicker(null)} title="Priority" value={priority} options={PRIORITIES} onPick={setPriority} /> : null}
    </>
  )
}
