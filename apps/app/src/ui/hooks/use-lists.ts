import { listsWithCounts, type ListWithCount } from "@personal/client"
import { useStore } from "../../data/session"
import { useLiveQuery } from "../../data/use-live-query"

export type { ListWithCount }

/** Lists (Inbox first) with the number of open tasks in each. */
export function useLists(): { lists: ListWithCount[]; loaded: boolean } {
  const store = useStore()
  return useLiveQuery<{ lists: ListWithCount[]; loaded: boolean }>(async () => ({ lists: await listsWithCounts(store.db), loaded: true }), [store], { lists: [], loaded: false })
}
