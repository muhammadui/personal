import { alertsShort, dueLabel, firstLine, repeatShort, standaloneReminders, type Stored } from "@personal/client"
import { BellRing, Plus } from "lucide-react-native"
import { useState } from "react"
import { Pressable, Text, View } from "react-native"
import { useNow, useTimeZone } from "../data/screen-hooks"
import { useLiveQuery } from "../data/use-live-query"
import { ReminderEditSheet } from "../reminders/reminder-edit-sheet"
import { useSession } from "../session/session-provider"
import { useQuickAdd } from "../shell/quick-add-provider"
import { useTheme } from "../theme/use-theme"
import { BackHeader } from "../ui/back-header"
import { Button } from "../ui/button"
import { EmptyState } from "../ui/empty-state"
import { FadeIn } from "../ui/fade-in"
import { List } from "../ui/list"
import { Screen } from "../ui/screen"

/** Standalone reminders still to come, soonest first. Tap one to edit it; New reminder opens quick add. */
export function RemindersScreen({ initialEdit }: { initialEdit?: string | undefined } = {}) {
  const t = useTheme()
  const { store } = useSession()
  const timeZone = useTimeZone()
  const now = useNow()
  const { openQuickAdd } = useQuickAdd()
  const [editing, setEditing] = useState<string | null>(initialEdit ?? null)
  const reminders = useLiveQuery<Stored<"reminders">[] | null>(() => standaloneReminders(store.db), [store], null)
  // A tapped notification can open a reminder that has already fired (no longer in the list).
  const opened = useLiveQuery(async () => (editing ? await store.db.reminders.get(editing) : undefined), [store, editing], undefined)
  const current = editing ? (reminders?.find((r) => r.id === editing) ?? (opened && !opened.deleted_at ? opened : undefined)) : undefined

  return (
    <Screen header={<BackHeader label="Back" actions={<Button label="New reminder" testID="new-reminder" variant="secondary" size="sm" icon={(c) => <Plus size={16} strokeWidth={2} color={c} />} onPress={() => openQuickAdd("reminder")} />} />} testID="reminders-screen">
      <FadeIn>
        <Text accessibilityRole="header" style={[t.type.title1, { color: t.color.ink }]}>
          Reminders
        </Text>
      </FadeIn>
      {reminders && reminders.length === 0 ? (
        <EmptyState icon={(c) => <BellRing size={24} strokeWidth={2} color={c} />} title="No reminders yet" action={<Button label="Add a reminder" variant="secondary" size="sm" onPress={() => openQuickAdd("reminder")} />}>
          Add one for anything that is not a task or a note.
        </EmptyState>
      ) : null}
      {reminders && reminders.length > 0 ? (
        <List testID="reminders-list">
          {reminders.map((r, i) => {
            const past = Date.parse(r.fire_at) < now.getTime()
            const meta = [dueLabel(r.fire_at, true, now, timeZone), alertsShort(r.alerts_before, r.nag_every_min, r.nag_count), r.recurrence_rule ? repeatShort(r.recurrence_rule) : ""].filter(Boolean).join(" · ")
            const details = r.body ? firstLine(r.body, 140) : ""
            return (
              <FadeIn key={r.id} index={i}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`${r.title}. ${meta}. Edit`}
                  onPress={() => setEditing(r.id)}
                  style={({ pressed }) => ({ flexDirection: "row", alignItems: "flex-start", gap: 12, minHeight: 56, paddingVertical: 10, paddingHorizontal: 12, backgroundColor: pressed ? t.color.surfaceSunken : "transparent" })}
                >
                  <View style={{ width: 32, height: 32, marginTop: 2, borderRadius: t.radius.md, backgroundColor: t.color.surfaceSunken, alignItems: "center", justifyContent: "center" }}>
                    <BellRing size={16} strokeWidth={2} color={t.color.inkSecondary} />
                  </View>
                  <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
                    <Text style={[t.type.bodyStrong, { color: t.color.ink }]}>{r.title}</Text>
                    {details ? (
                      <Text numberOfLines={1} style={{ fontFamily: t.type.body.fontFamily, fontSize: 13, lineHeight: 18, color: t.color.inkSecondary }}>
                        {details}
                      </Text>
                    ) : null}
                    <Text style={{ fontFamily: t.type.meta.fontFamily, fontSize: 12, lineHeight: 16, color: past ? t.color.warn : t.color.inkMuted }}>{meta}</Text>
                  </View>
                </Pressable>
              </FadeIn>
            )
          })}
        </List>
      ) : null}
      {current ? <ReminderEditSheet key={current.id} reminder={current} onClose={() => setEditing(null)} /> : null}
    </Screen>
  )
}
