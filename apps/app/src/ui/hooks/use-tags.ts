import { tagsByNote, tagsByTask, tagsWithCounts, type Stored, type TagWithCount } from "@personal/client"
import { useStore } from "../../data/session"
import { useLiveQuery } from "../../data/use-live-query"

export type { TagWithCount }

type Tags = { tags: TagWithCount[]; loaded: boolean }

/** Every tag (one per name), with how many live notes and open tasks use it. */
export function useTags(): Tags {
  const store = useStore()
  return useLiveQuery<Tags>(
    async () => ({ tags: await tagsWithCounts(store.db), loaded: true }),
    [store],
    { tags: [], loaded: false },
  )
}

const EMPTY = new Map<string, Stored<"tags">[]>()

/** Tags of every note, by note id. */
export function useNoteTags(): Map<string, Stored<"tags">[]> {
  const store = useStore()
  return useLiveQuery(() => tagsByNote(store.db), [store], EMPTY)
}

/** Tags of every task, by task id. */
export function useTaskTags(): Map<string, Stored<"tags">[]> {
  const store = useStore()
  return useLiveQuery(() => tagsByTask(store.db), [store], EMPTY)
}
