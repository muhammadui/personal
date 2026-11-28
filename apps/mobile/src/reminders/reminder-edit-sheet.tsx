import { cancelReminder, draftFromReminder, draftProblem, draftToInput, updateStandaloneReminder, type ReminderDraft, type Stored } from "@personal/client"
import { Trash2 } from "lucide-react-native"
import { useState } from "react"
import { Text, View } from "react-native"
import { useTimeZone } from "../data/screen-hooks"
import { useSession } from "../session/session-provider"
import { useTheme } from "../theme/use-theme"
import { Button } from "../ui/button"
import { haptic } from "../ui/haptics"
import { Sheet } from "../ui/sheet"
import { useToast } from "../ui/toast-provider"
import { ReminderForm } from "./reminder-form"

/** Edit a standalone reminder: the quick add reminder form, filled in, with Delete. */
export function ReminderEditSheet({ reminder, onClose }: { reminder: Stored<"reminders">; onClose: () => void }) {
  const t = useTheme()
  const { store } = useSession()
  const timeZone = useTimeZone()
  const { showToast } = useToast()
  const [draft, setDraft] = useState<ReminderDraft>(() => draftFromReminder(reminder, timeZone))
  const now = new Date()
  const problem = draftProblem(draft, now, timeZone)

  const save = async () => {
    const input = draftToInput(draft, timeZone)
    if (!input || problem) return
    haptic("success")
    await updateStandaloneReminder(store, reminder.id, input)
    onClose()
    showToast({ message: "Reminder saved" })
  }

  const remove = async () => {
    haptic("warning")
    const before = reminder.status
    await cancelReminder(store, reminder.id)
    onClose()
    showToast({ message: "Reminder deleted", actionLabel: "Undo", onAction: () => void store.update("reminders", reminder.id, { status: before }) })
  }

  return (
    <Sheet open onClose={onClose} label="Edit reminder" gap={18} testID="reminder-edit">
      <Text accessibilityRole="header" style={[t.type.title3, { color: t.color.ink }]}>
        Edit reminder
      </Text>
      <ReminderForm value={draft} onChange={setDraft} timeZone={timeZone} now={now} />
      <View style={{ flexDirection: "row", gap: 10 }}>
        <Button label="Cancel" variant="secondary" size="xl" style={{ flex: 1 }} onPress={onClose} />
        <Button label="Save" testID="reminder-save" size="xl" style={{ flex: 2 }} disabled={problem !== null} onPress={() => void save()} />
      </View>
      <Button label="Delete reminder" variant="ghost" tone="danger" icon={(c) => <Trash2 size={16} strokeWidth={2} color={c} />} onPress={() => void remove()} />
    </Sheet>
  )
}
