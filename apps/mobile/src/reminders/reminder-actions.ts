import { acknowledgeOccurrence, getTimeZone, type Store } from "@personal/client"
import { isReminderData } from "./local-plan"
import { rescheduleLocalAlerts, type NotificationsPort } from "./reschedule"

/** Buttons on a reminder notification (category "reminder"). */
export const ACTION_DONE = "done"
export const ACTION_SNOOZE_10 = "snooze-10"
/** What expo-notifications reports when the notification itself is tapped. */
export const ACTION_OPEN = "expo.modules.notifications.actions.DEFAULT"

export const SNOOZE_MS = 10 * 60 * 1000

export type ActionResult = "done" | "snoozed" | "open" | "missing" | "ignored"

/** The occurrence's time: stored with local alerts, and in the `at` query of the push's url. */
export function fireAtOf(data: Record<string, unknown>): string | null {
  if (typeof data.fireAt === "string") return data.fireAt
  if (typeof data.url === "string") {
    const at = /[?&]at=([^&]+)/.exec(data.url)?.[1]
    if (at) return decodeURIComponent(at)
  }
  return null
}

/**
 * Done or Snooze from a notification button, from the lock screen or with the app closed. Uses the
 * shared actions, so it is one local write plus the outbox; sync sends it when the phone is online.
 * Then the occurrence's other alerts are cancelled and taken off the screen.
 */
export async function handleReminderAction(
  store: Store,
  port: NotificationsPort,
  data: unknown,
  actionId: string,
  now: () => number = Date.now,
): Promise<ActionResult> {
  if (!isReminderData(data)) return "ignored"
  if (actionId !== ACTION_DONE && actionId !== ACTION_SNOOZE_10) return "open"
  const reminder = await store.db.reminders.get(data.reminderId)
  const fireAt = fireAtOf(data)
  // A push for a reminder this phone has not synced yet: open the app instead of guessing.
  if (!reminder || !fireAt) return "missing"
  const timeZone = await getTimeZone(store.db)
  if (actionId === ACTION_DONE) {
    await acknowledgeOccurrence(store, reminder, fireAt, "done", { timeZone })
  } else {
    await acknowledgeOccurrence(store, reminder, fireAt, "snoozed", { timeZone, snoozeUntil: new Date(now() + SNOOZE_MS).toISOString() })
  }
  await rescheduleLocalAlerts(port, store, now)
  return actionId === ACTION_DONE ? "done" : "snoozed"
}
