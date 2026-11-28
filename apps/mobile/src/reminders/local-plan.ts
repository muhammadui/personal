import { NATIVE_NOTIFICATION_CATEGORY, NATIVE_NOTIFICATION_CHANNEL, alertBody, type NativeReminderPush } from "@personal/core"
import { formatClock, reminderLink, upcomingAlerts, type PendingAlert, type Stored } from "@personal/client"

/** How far ahead the phone hands alerts to the OS (docs/reminders.md "Phone: local notifications"). */
export const LOCAL_HORIZON_MS = 7 * 24 * 60 * 60 * 1000
/** iOS keeps at most 64 pending local notifications per app; stay under it with room to spare. */
export const LOCAL_LIMIT = 60
/** The notification category with the Done and Snooze buttons (the APNs push uses the same name). */
export const REMINDER_CATEGORY = NATIVE_NOTIFICATION_CATEGORY
/** Android channel for reminders (high importance, reminder vibration). */
export const REMINDER_CHANNEL = NATIVE_NOTIFICATION_CHANNEL

/** What the phone stores with each reminder notification, the same fields as the native push. */
export type LocalAlertData = NativeReminderPush & { fireAt: string; offsetMin: number; sig: string }

export type LocalAlert = {
  /** The alert key: `<occurrenceId>` or `<occurrenceId>@<offset>`. Also the notification identifier. */
  identifier: string
  at: string
  title: string
  body: string
  data: LocalAlertData
}

/** A notification the OS already knows about (scheduled or on screen), as far as the planner cares. */
export type KnownNotification = { identifier: string; data: Record<string, unknown> | null | undefined }

export type LocalPlan = {
  /** New or changed alerts to schedule, soonest first. */
  schedule: LocalAlert[]
  /** Scheduled reminder notifications that should no longer fire. */
  cancel: string[]
  /** Reminder notifications on screen whose occurrence is done, snoozed or whose reminder is gone. */
  dismiss: string[]
}

/** Title and body exactly as the server's push (`alertContent` in apps/api/src/hub/schedule.ts). */
export function localAlert(a: PendingAlert): LocalAlert {
  const title = a.reminder.title.slice(0, 200)
  const body = [alertBody(a.offsetMin, formatClock(a.fireAt, a.reminder.timezone)), a.reminder.body].filter(Boolean).join("\n").slice(0, 1000)
  const url = reminderLink(a)
  // Changes when anything shown or the time changes, so an edited reminder is scheduled again.
  const sig = `${a.at}|${title}|${body}`
  return {
    identifier: a.key,
    at: a.at,
    title,
    body,
    data: { type: "reminder", reminderId: a.reminder.id, occurrenceId: a.occurrenceId, alertKey: a.key, title, body, url, fireAt: a.fireAt, offsetMin: a.offsetMin, sig },
  }
}

export function isReminderData(data: unknown): data is LocalAlertData {
  if (!data || typeof data !== "object") return false
  const d = data as Record<string, unknown>
  return d.type === "reminder" && typeof d.occurrenceId === "string" && typeof d.reminderId === "string"
}

/**
 * Which local notifications to schedule, cancel and dismiss so the OS holds exactly the soonest
 * `limit` alerts of the next 7 days. Idempotent: running it again with the result applied gives an
 * empty plan. Pure, so it is tested directly.
 */
export function planLocalAlerts(input: {
  reminders: Stored<"reminders">[]
  occurrences: Stored<"reminder_occurrences">[]
  now: number
  scheduled: KnownNotification[]
  presented: KnownNotification[]
  limit?: number
  horizonMs?: number
}): LocalPlan {
  const acked = new Set(input.occurrences.filter((o) => o.acknowledged_at && !o.deleted_at).map((o) => o.id))
  const wanted = upcomingAlerts(input.reminders, acked, input.now, input.horizonMs ?? LOCAL_HORIZON_MS)
    .slice(0, input.limit ?? LOCAL_LIMIT)
    .map(localAlert)
  const wantedById = new Map(wanted.map((a) => [a.identifier, a]))

  const scheduledReminders = input.scheduled.filter((n) => isReminderData(n.data))
  const scheduledSig = new Map(scheduledReminders.map((n) => [n.identifier, (n.data as LocalAlertData).sig]))

  const schedule = wanted.filter((a) => scheduledSig.get(a.identifier) !== a.data.sig)
  const cancel = scheduledReminders.filter((n) => !wantedById.has(n.identifier)).map((n) => n.identifier)

  const byId = new Map(input.reminders.map((r) => [r.id, r]))
  const dismiss = input.presented
    .filter((n) => isReminderData(n.data))
    .filter((n) => {
      const d = n.data as LocalAlertData
      // A snoozed or done reminder turns "done", so its old alerts go too. A reminder this phone
      // has not synced yet (a push that arrived first) stays on screen.
      const r = byId.get(d.reminderId)
      return acked.has(d.occurrenceId) || (r !== undefined && (r.status !== "scheduled" || Boolean(r.deleted_at)))
    })
    .map((n) => n.identifier)

  return { schedule, cancel, dismiss }
}
