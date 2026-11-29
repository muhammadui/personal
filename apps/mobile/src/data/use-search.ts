import { buildSearchDocs, liveQuery, SearchIndex, type SearchHit } from "@personal/client"
import { useEffect, useMemo, useState } from "react"
import { useSession } from "../session/session-provider"

/** Search notes, tasks and tags offline with the shared MiniSearch index. Re-indexes when the tables change. */
export function useSearch(query: string): { hits: SearchHit[]; ready: boolean } {
  const { store } = useSession()
  const index = useMemo(() => new SearchIndex(), [])
  const [version, setVersion] = useState(0)

  useEffect(() => {
    const sub = liveQuery(() => buildSearchDocs(store.db)).subscribe({
      next: (docs) => {
        index.load(docs)
        setVersion((v) => v + 1)
      },
      error: (e: unknown) => console.error("Search index failed", e),
    })
    return () => sub.unsubscribe()
  }, [store, index])

  const hits = useMemo(() => (version > 0 ? index.search(query) : []), [index, query, version])
  return { hits, ready: version > 0 }
}
