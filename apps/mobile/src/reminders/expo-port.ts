import * as Notifications from "expo-notifications"
import { Platform } from "react-native"
import { REMINDER_CATEGORY, REMINDER_CHANNEL, type LocalAlert } from "./local-plan"
import type { NotificationsPort } from "./reschedule"

function content(alert: Pick<LocalAlert, "title" | "body" | "data">): Notifications.NotificationContentInput {
  return {
    title: alert.title,
    body: alert.body,
    data: alert.data,
    sound: "default",
    categoryIdentifier: REMINDER_CATEGORY,
    // iPhone: group an occurrence's alerts, as the APNs push does with thread-id.
    ...(Platform.OS === "ios" ? { threadIdentifier: alert.data.occurrenceId } : {}),
    priority: Notifications.AndroidNotificationPriority.MAX,
  }
}

/** The real notifications port on the phone (expo-notifications). */
export const expoPort: NotificationsPort = {
  async getScheduled() {
    const all = await Notifications.getAllScheduledNotificationsAsync()
    return all.map((r) => ({ identifier: r.identifier, data: r.content.data }))
  },
  async getPresented() {
    const all = await Notifications.getPresentedNotificationsAsync()
    return all.map((n) => ({ identifier: n.request.identifier, data: n.request.content.data }))
  },
  async schedule(alert) {
    await Notifications.scheduleNotificationAsync({
      identifier: alert.identifier,
      content: content(alert),
      // Exact alarm on Android (setExactAndAllowWhileIdle) when the app may use exact alarms.
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: new Date(alert.at), channelId: REMINDER_CHANNEL },
    })
  },
  async present(alert) {
    await Notifications.scheduleNotificationAsync({
      identifier: alert.identifier,
      content: content(alert),
      trigger: { channelId: REMINDER_CHANNEL },
    })
  },
  async cancel(identifier) {
    await Notifications.cancelScheduledNotificationAsync(identifier)
  },
  async dismiss(identifier) {
    await Notifications.dismissNotificationAsync(identifier)
  },
}
