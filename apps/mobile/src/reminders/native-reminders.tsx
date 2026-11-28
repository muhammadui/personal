import { liveQuery } from "@personal/client"
import * as Notifications from "expo-notifications"
import * as SecureStore from "expo-secure-store"
import { useEffect } from "react"
import { AppState, Platform } from "react-native"
import { sessionCookie } from "../auth/auth-client"
import { API_URL } from "../config/config"
import { registerNativePush } from "../push/register-native-push"
import { PUSH_TOKEN_KEY, useSessionContext } from "../session/session-provider"
import { expoPort } from "./expo-port"
import { handleResponse } from "./notification-events"
import { askForExactAlarmsOnce, askForNotificationsOnce, notificationsAllowed, onNotificationsAllowed, setUpNotifications } from "./notification-setup"
import { setLiveReminderStore } from "./reminder-store"
import { clearLocalAlerts, rescheduleLocalAlerts } from "./reschedule"

const TOKEN_TIMEOUT_MS = 15_000

async function deviceToken(): Promise<string> {
  const token = await Promise.race([
    Notifications.getDevicePushTokenAsync(),
    new Promise<never>((_, reject) => setTimeout(() => reject(new Error("timed out")), TOKEN_TIMEOUT_MS)),
  ])
  if (typeof token.data !== "string") throw new Error("not a string token")
  return token.data
}

/**
 * Phone reminders without a screen (N-B5, docs/reminders.md "Phone: local notifications"):
 * hands the next alerts to the OS as exact-time local notifications after every local change,
 * every sync and whenever the app opens or goes to the background; asks for permission the first
 * time there is something to alert; registers the push token. Renders nothing.
 */
export function NativeReminders() {
  const { state } = useSessionContext()
  const session = state.status === "ready" ? state.session : null
  const store = session?.store ?? null
  const engine = session?.engine ?? null
  const deviceId = store?.deviceId ?? null
  const signedOut = state.status === "signed-out"

  useEffect(() => {
    if (!store || !engine) return
    let stopped = false
    let asked = false
    let timer: ReturnType<typeof setTimeout> | null = null
    setLiveReminderStore({ store, syncNow: () => engine.syncNow() })

    const replan = async (force = false) => {
      if (stopped) return
      await setUpNotifications()
      const plan = await rescheduleLocalAlerts(expoPort, store, Date.now, { force })
      if (plan.schedule.length || plan.cancel.length || plan.dismiss.length) {
        console.log(`[reminders] scheduled ${plan.schedule.length}, cancelled ${plan.cancel.length}, dismissed ${plan.dismiss.length}`)
      }
      // The first time there is something to alert, ask (never on first launch).
      if (!asked && !stopped && (plan.schedule.length > 0 || (await expoPort.getScheduled()).length > 0)) {
        asked = true
        if ((await askForNotificationsOnce()) && (await askForExactAlarmsOnce())) await replan(true)
      }
    }
    const soon = () => {
      if (timer) clearTimeout(timer)
      timer = setTimeout(() => void replan().catch((e: unknown) => console.error("[reminders] Scheduling failed", e)), 250)
    }

    // Local changes and synced changes both land in these tables.
    const sub = liveQuery(async () => {
      await store.db.reminders.count()
      await store.db.reminder_occurrences.count()
      return Date.now()
    }).subscribe({ next: soon, error: (e: unknown) => console.error("[reminders] Watch failed", e) })
    let lastSync = engine.getStatus().lastSyncAt
    const unsubscribeEngine = engine.subscribe(() => {
      const at = engine.getStatus().lastSyncAt
      if (at !== lastSync) {
        lastSync = at
        soon()
      }
    })
    const appState = AppState.addEventListener("change", (s) => {
      if (s === "active" || s === "background") soon()
    })
    // The app was opened by tapping a notification.
    const last = Notifications.getLastNotificationResponse()
    if (last) {
      Notifications.clearLastNotificationResponse()
      void handleResponse(last).catch((e: unknown) => console.error("[reminders] Notification action failed", e))
    }

    return () => {
      stopped = true
      if (timer) clearTimeout(timer)
      sub.unsubscribe()
      unsubscribeEngine()
      appState.remove()
      setLiveReminderStore(null)
    }
  }, [store, engine])

  // Push token: register on start when notifications are allowed, and again when it changes.
  useEffect(() => {
    if (!deviceId || (Platform.OS !== "ios" && Platform.OS !== "android")) return
    const platform = Platform.OS
    const register = (token?: string) =>
      registerNativePush({
        platform,
        deviceId,
        getToken: deviceToken,
        baseUrl: API_URL,
        cookie: sessionCookie,
        saveToken: (t) => SecureStore.setItemAsync(PUSH_TOKEN_KEY, t),
        ...(token ? { token } : {}),
      })
    let cancelled = false
    let registered = false
    const tryRegister = async () => {
      if (cancelled || registered) return
      registered = true
      if (!(await notificationsAllowed())) {
        registered = false
        return
      }
      const result = await register()
      console.log(`[push] ${result}`)
      // Offline or server error: try again next time the app comes back.
      if (result === "failed") registered = false
    }
    void tryRegister()
    // Permission comes after the first reminder, or from the system settings.
    const unsubscribeAllowed = onNotificationsAllowed(() => void tryRegister())
    const appState = AppState.addEventListener("change", (s) => {
      if (s === "active") void tryRegister()
    })
    const tokenSub = Notifications.addPushTokenListener((t) => {
      if (typeof t.data === "string") void register(t.data)
    })
    return () => {
      cancelled = true
      unsubscribeAllowed()
      appState.remove()
      tokenSub.remove()
    }
  }, [deviceId])

  // Signed out: the previous account's reminders must not ring on this phone.
  useEffect(() => {
    if (!signedOut) return
    void clearLocalAlerts(expoPort).catch((e: unknown) => console.warn("[reminders] Could not clear notifications", e))
    void SecureStore.deleteItemAsync(PUSH_TOKEN_KEY).catch(() => undefined)
  }, [signedOut])

  return null
}
