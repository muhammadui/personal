import { reminderTargets } from "@personal/client"
import { useStore } from "../../data/session"
import { useLiveQuery } from "../../data/use-live-query"

const EMPTY = new Map<string, string>()

/** Item id -> fire time of its scheduled reminder, for the bell marker on rows. */
export function useReminderTargets(): Map<string, string> {
  const store = useStore()
  return useLiveQuery(() => reminderTargets(store.db), [store], EMPTY)
}
