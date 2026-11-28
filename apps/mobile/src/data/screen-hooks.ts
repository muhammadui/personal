import {
  DEFAULT_TIMEZONE,
  foldersWithCounts,
  getSettings,
  listsWithCounts,
  reminderTargets,
  tagsByNote,
  tagsByTask,
  tagsWithCounts,
  unsyncedIds,
  type FolderRow,
  type ListWithCount,
  type Stored,
  type TagWithCount,
} from "@personal/client"
import { useEffect, useState } from "react"
import { AppState } from "react-native"
import { useSession } from "../session/session-provider"
import { useLiveQuery } from "./use-live-query"

/**
 * React hooks over the shared queries in @personal/client, kept live. The same hooks as the web
 * app's apps/app/src/ui/hooks; no data logic lives here.
 */

/** The current time, refreshed every 30 seconds and when the app comes back to the foreground. */
export function useNow(intervalMs = 30_000): Date {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const tick = () => setNow(new Date())
    const id = setInterval(tick, intervalMs)
    const sub = AppState.addEventListener("change", (s) => {
      if (s === "active") tick()
    })
    return () => {
      clearInterval(id)
      sub.remove()
    }
  }, [intervalMs])
  return now
}

/** The settings record (undefined until the first sync brings it), and the user's time zone. */
export function useSettings(): { settings: Stored<"settings"> | undefined; timeZone: string } {
  const { store } = useSession()
  const settings = useLiveQuery(() => getSettings(store.db), [store], undefined)
  return { settings, timeZone: settings?.timezone ?? DEFAULT_TIMEZONE }
}

export function useTimeZone(): string {
  return useSettings().timeZone
}

export function useLists(): { lists: ListWithCount[]; loaded: boolean } {
  const { store } = useSession()
  return useLiveQuery<{ lists: ListWithCount[]; loaded: boolean }>(async () => ({ lists: await listsWithCounts(store.db), loaded: true }), [store], { lists: [], loaded: false })
}

export function useFolders(): { tree: FolderRow[]; folders: Stored<"folders">[]; loaded: boolean } {
  const { store } = useSession()
  return useLiveQuery<{ tree: FolderRow[]; folders: Stored<"folders">[]; loaded: boolean }>(async () => ({ ...(await foldersWithCounts(store.db)), loaded: true }), [store], { tree: [], folders: [], loaded: false })
}

export function useTags(): { tags: TagWithCount[]; loaded: boolean } {
  const { store } = useSession()
  return useLiveQuery<{ tags: TagWithCount[]; loaded: boolean }>(async () => ({ tags: await tagsWithCounts(store.db), loaded: true }), [store], { tags: [], loaded: false })
}

const NO_TAGS = new Map<string, Stored<"tags">[]>()
export function useNoteTags(): Map<string, Stored<"tags">[]> {
  const { store } = useSession()
  return useLiveQuery(() => tagsByNote(store.db), [store], NO_TAGS)
}
export function useTaskTags(): Map<string, Stored<"tags">[]> {
  const { store } = useSession()
  return useLiveQuery(() => tagsByTask(store.db), [store], NO_TAGS)
}

const NO_TARGETS = new Map<string, string>()
export function useReminderTargets(): Map<string, string> {
  const { store } = useSession()
  return useLiveQuery(() => reminderTargets(store.db), [store], NO_TARGETS)
}

const NO_IDS = new Set<string>()
export function useUnsyncedIds(): Set<string> {
  const { store } = useSession()
  return useLiveQuery(() => unsyncedIds(store.db), [store], NO_IDS)
}
