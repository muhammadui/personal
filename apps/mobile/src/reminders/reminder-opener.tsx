import { useRouter, type Href } from "expo-router"
import { useEffect } from "react"
import { useSession } from "../session/session-provider"
import { onReminderOpened, takeOpenedReminder } from "./notification-events"
import { reminderIdFromLink, reminderRoute } from "./open-reminder"

/**
 * Opens what a tapped reminder notification points at (N-B5 left the tap as a link). Mounted
 * once the session is ready: a tap that started the app is picked up with `takeOpenedReminder`,
 * later taps arrive through `onReminderOpened`.
 */
export function ReminderOpener() {
  const router = useRouter()
  const { store } = useSession()

  useEffect(() => {
    let live = true
    const open = async (url: string) => {
      const id = reminderIdFromLink(url)
      const reminder = id ? await store.db.reminders.get(id) : undefined
      if (live) router.push(reminderRoute(reminder) as Href)
    }
    const fail = (e: unknown) => console.error("[reminders] Could not open the reminder", e)
    const pending = takeOpenedReminder()
    if (pending) void open(pending).catch(fail)
    const off = onReminderOpened((url) => {
      takeOpenedReminder()
      void open(url).catch(fail)
    })
    return () => {
      live = false
      off()
    }
  }, [router, store])

  return null
}
