import { allTags, tagUseCounts, tagsByNote, tagsByTask, type Stored } from "@personal/client"
import { useStore } from "../../data/session"
import { useLiveQuery } from "../../data/use-live-query"

export type TagWithCount = Stored<"tags"> & { notes: number; tasks: number }

type Tags = { tags: TagWithCount[]; loaded: boolean }

/** Every tag (one per name), with how many live notes and open tasks use it. */
export function useTags(): Tags {
  const store = useStore()
  return useLiveQuery<Tags>(
    async () => {
      const [tags, counts] = await Promise.all([allTags(store.db), tagUseCounts(store.db)])
      return { tags: tags.map((t) => ({ ...t, notes: counts.get(t.id)?.notes ?? 0, tasks: counts.get(t.id)?.tasks ?? 0 })), loaded: true }
    },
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
