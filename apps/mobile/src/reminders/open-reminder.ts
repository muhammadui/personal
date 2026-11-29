import type { Stored } from "@personal/client"

/** The reminder id in a notification link (`reminderLink`: `/reminders/<occurrence>?reminder=<id>&at=…`). */
export function reminderIdFromLink(url: string): string | null {
  const query = url.split("?")[1]
  if (!query) return null
  for (const part of query.split("&")) {
    const [k, v] = part.split("=")
    if (k === "reminder" && v) return decodeURIComponent(v)
  }
  return null
}

/**
 * Where a tapped reminder notification opens on the phone: its task or note, or for a reminder of
 * its own, the Reminders screen with its edit sheet open (as `use-open-target.ts` does on the web).
 * Unknown here (deleted, or not synced yet): the Reminders screen.
 */
export function reminderRoute(reminder: Pick<Stored<"reminders">, "id" | "target_type" | "target_id"> | undefined): string {
  if (!reminder) return "/reminders"
  if (reminder.target_type === "task") return `/task/${reminder.target_id}`
  if (reminder.target_type === "note") return `/note/${reminder.target_id}`
  return `/reminders?edit=${reminder.id}`
}
