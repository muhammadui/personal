import * as Notifications from "expo-notifications"
import * as SecureStore from "expo-secure-store"
import { Alert, Platform } from "react-native"
import { REMINDER_CATEGORY, REMINDER_CHANNEL } from "./local-plan"
import { ACTION_DONE, ACTION_SNOOZE_10 } from "./reminder-actions"

/**
 * The reminder vibration, the same pulses as the web app's `REMINDER_VIBRATION`
 * (apps/app/src/ui/haptics.ts). Android patterns start with a pause, hence the leading 0.
 */
export const REMINDER_VIBRATION = [200, 120, 200, 120, 200]
export const ANDROID_REMINDER_VIBRATION = [0, ...REMINDER_VIBRATION]

const ASKED_NOTIFICATIONS_KEY = "personal.askedNotifications"
const ASKED_EXACT_ALARMS_KEY = "personal.askedExactAlarms"

let setUp: Promise<void> | null = null

/**
 * Channel, category (Done / Snooze 10 min) and the foreground behaviour. Safe to call many times;
 * runs once per process (the app, or a background task started by the OS).
 */
export function setUpNotifications(): Promise<void> {
  setUp ??= (async () => {
    Notifications.setNotificationHandler({
      handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
    })
    if (Platform.OS === "android") {
      await Notifications.setNotificationChannelAsync(REMINDER_CHANNEL, {
        name: "Reminders",
        importance: Notifications.AndroidImportance.MAX,
        vibrationPattern: ANDROID_REMINDER_VIBRATION,
        enableVibrate: true,
        sound: "default",
        lockscreenVisibility: Notifications.AndroidNotificationVisibility.PRIVATE,
        showBadge: true,
      })
    }
    // Buttons work from the lock screen without unlocking or opening the app.
    await Notifications.setNotificationCategoryAsync(REMINDER_CATEGORY, [
      { identifier: ACTION_DONE, buttonTitle: "Done", options: { opensAppToForeground: false, isAuthenticationRequired: false } },
      { identifier: ACTION_SNOOZE_10, buttonTitle: "Snooze 10 min", options: { opensAppToForeground: false, isAuthenticationRequired: false } },
    ])
  })().catch((e: unknown) => {
    setUp = null
    console.warn("Notification setup failed", e)
  })
  return setUp
}

async function flag(key: string): Promise<boolean> {
  return (await SecureStore.getItemAsync(key).catch(() => null)) === "1"
}
async function setFlag(key: string): Promise<void> {
  await SecureStore.setItemAsync(key, "1").catch((e: unknown) => console.warn("Could not save a flag", e))
}

/** Whether the app may show notifications, without asking. */
export async function notificationsAllowed(): Promise<boolean> {
  const p = await Notifications.getPermissionsAsync()
  return p.granted || p.ios?.status === Notifications.IosAuthorizationStatus.PROVISIONAL
}

const allowedListeners = new Set<() => void>()
/** Called when the user allows notifications from the app's own prompt (push registration waits for it). */
export function onNotificationsAllowed(fn: () => void): () => void {
  allowedListeners.add(fn)
  return () => allowedListeners.delete(fn)
}

/**
 * Ask once, the first time there is a reminder to alert (docs/reminders.md "Permission": never on
 * first launch). Returns whether notifications are allowed now.
 */
export async function askForNotificationsOnce(): Promise<boolean> {
  if (await notificationsAllowed()) return true
  if (await flag(ASKED_NOTIFICATIONS_KEY)) return false
  await setFlag(ASKED_NOTIFICATIONS_KEY)
  const p = await Notifications.requestPermissionsAsync({ ios: { allowAlert: true, allowSound: true, allowBadge: false } })
  if (p.granted) for (const fn of allowedListeners) fn()
  return p.granted
}

/**
 * Android 12+: exact alarms make reminders ring on the minute. The app declares USE_EXACT_ALARM
 * (granted at install on Android 13+) and SCHEDULE_EXACT_ALARM (Android 12). If exact alarms are
 * still not allowed (the user turned them off), explain once and open the system setting.
 * Without them reminders still fire, possibly a few minutes late. Returns true when the user
 * newly allowed them, so the caller schedules everything again as exact alarms.
 */
export async function askForExactAlarmsOnce(): Promise<boolean> {
  if (Platform.OS !== "android") return false
  const current = await Notifications.getExactAlarmPermissionsAsync()
  if (current.granted || (await flag(ASKED_EXACT_ALARMS_KEY))) return false
  await setFlag(ASKED_EXACT_ALARMS_KEY)
  const open = await new Promise<boolean>((resolve) =>
    Alert.alert("Ring reminders on time", "Allow alarms and reminders so your reminders go off at the exact minute, even when the phone is idle.", [
      { text: "Not now", style: "cancel", onPress: () => resolve(false) },
      { text: "Open settings", onPress: () => resolve(true) },
    ]),
  )
  if (!open) return false
  try {
    return (await Notifications.requestExactAlarmPermissionsAsync()).granted
  } catch (e) {
    console.warn("Could not open the exact alarm setting", e)
    return false
  }
}
