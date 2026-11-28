import { recordsForHits, type HitRecords, type SearchHit } from "@personal/client"
import { useStore } from "../../data/session"
import { useLiveQuery } from "../../data/use-live-query"

export type { HitRecords }
const EMPTY: HitRecords = { notes: new Map(), tasks: new Map() }

/** The notes and tasks behind search hits, for meta lines (edited time, due date, locked). */
export function useHitRecords(hits: SearchHit[]): HitRecords {
  const store = useStore()
  const key = hits.map((h) => `${h.kind}:${h.id}`).join(",")
  // `key` stands for `hits`, which is a new array on every render.
  return useLiveQuery(() => recordsForHits(store.db, hits), [store, key], EMPTY)
}
