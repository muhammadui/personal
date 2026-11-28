import { unsyncedIds } from "@personal/client"
import { useStore } from "../../data/session"
import { useLiveQuery } from "../../data/use-live-query"

const EMPTY = new Set<string>()

/** Ids of records with changes still waiting in the outbox, for "Not synced" markers. */
export function useUnsyncedIds(): Set<string> {
  const store = useStore()
  return useLiveQuery(() => unsyncedIds(store.db), [store], EMPTY)
}
