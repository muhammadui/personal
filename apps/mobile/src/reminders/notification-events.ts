import * as Notifications from "expo-notifications"
import * as TaskManager from "expo-task-manager"
import { expoPort } from "./expo-port"
import { setUpNotifications } from "./notification-setup"
import { handleReminderAction } from "./reminder-actions"
import { withReminderStore } from "./reminder-store"
import { showPushedAlert } from "./reschedule"

/**
 * Notification events that must be handled even when no screen is open. Imported once from
 * `index.ts`, so the task is defined in module scope before the OS asks for it:
 * - Android: data-only FCM pushes (the app shows the notification itself) and Done / Snooze taps
 *   with the app in the background or closed arrive in this task.
 * - Every platform: taps and button presses while the app runs arrive at the listener.
 */
export const NOTIFICATION_TASK = "personal-notification-task"

type OpenListener = (url: string) => void
let pendingOpen: string | null = null
const openListeners = new Set<OpenListener>()

/** The in-app path of the reminder whose notification was tapped (for the reminder screen, N-B3). */
export function takeOpenedReminder(): string | null {
  const url = pendingOpen
  pendingOpen = null
  return url
}
export function onReminderOpened(fn: OpenListener): () => void {
  openListeners.add(fn)
  return () => openListeners.delete(fn)
}

// The listener and the Android task can both see one button press; handle it once.
const handled = new Set<string>()

export async function handleResponse(response: Notifications.NotificationResponse): Promise<void> {
  const request = response.notification.request
  const once = `${request.identifier}|${response.actionIdentifier}|${response.notification.date}`
  if (handled.has(once)) return
  handled.add(once)
  await setUpNotifications()
  const data = request.content.data
  const result = await withReminderStore((store) => handleReminderAction(store, expoPort, data, response.actionIdentifier), { sync: true })
  console.log(`[reminders] ${response.actionIdentifier} on ${request.identifier}: ${result ?? "signed out"}`)
  if (result === "open" || result === "missing") {
    const url = typeof data?.url === "string" ? data.url : null
    if (url) {
      pendingOpen = url
      for (const fn of openListeners) fn(url)
    }
  }
  // Android leaves the notification up after a button press; take it away.
  if (result === "done" || result === "snoozed") await expoPort.dismiss(request.identifier).catch(() => undefined)
}

/** FCM data arrives flat (all strings) or as one JSON string, depending on the path. */
export function pushData(raw: Record<string, unknown> | undefined): Record<string, unknown> {
  if (!raw) return {}
  if (typeof raw.dataString === "string") {
    try {
      return { ...raw, ...(JSON.parse(raw.dataString) as Record<string, unknown>) }
    } catch {
      return raw
    }
  }
  return raw
}

TaskManager.defineTask<Notifications.NotificationTaskPayload>(NOTIFICATION_TASK, async ({ data, error }) => {
  if (error) {
    console.warn("[reminders] Notification task error", error)
    return
  }
  try {
    if ("actionIdentifier" in data) {
      await handleResponse(data)
      return
    }
    // A push. iPhone pushes are alerts the OS shows; only Android's data-only ones need showing.
    if (data.notification) return
    await setUpNotifications()
    const payload = pushData(data.data)
    const acked = async (occurrenceId: string) =>
      (await withReminderStore(async (store) => Boolean((await store.db.reminder_occurrences.get(occurrenceId))?.acknowledged_at))) ?? false
    const result = await showPushedAlert(expoPort, payload, acked)
    console.log(`[reminders] Push ${String(payload.alertKey)}: ${result}`)
  } catch (e) {
    console.error("[reminders] Notification task failed", e)
  }
})

void Notifications.registerTaskAsync(NOTIFICATION_TASK).catch((e: unknown) => console.warn("[reminders] Could not register the notification task", e))

Notifications.addNotificationResponseReceivedListener((response) => {
  void handleResponse(response).catch((e: unknown) => console.error("[reminders] Notification action failed", e))
})
