import { compactPageDoc, createPageUndoManager, openPageDoc, type OpenDoc, type Store } from "@personal/client"
import { useEffect, useRef, useState } from "react"
import type * as Y from "yjs"
import { rendererFor } from "./page-renderer"

type Entry = { open: OpenDoc; ready: boolean; failed: boolean; undo: Y.UndoManager }

/**
 * Keeps the current page's Yjs doc open, plus its neighbours preloaded (plan section 6: at most
 * three page docs in memory), so flipping a page shows ink at once. Each doc keeps its own undo
 * history while it stays open. A doc that is let go is closed after its saves land, then its log
 * is compacted when it has grown (erased strokes are garbage-collected).
 */
export function usePageDocs(store: Store, pageIds: readonly string[], currentId: string | null, key: CryptoKey | undefined) {
  const entries = useRef(new Map<string, Entry>())
  const [, setTick] = useState(0)

  const at = currentId ? pageIds.indexOf(currentId) : -1
  const wanted = at < 0 ? [] : [pageIds[at], pageIds[at - 1], pageIds[at + 1]].filter((x): x is string => Boolean(x))
  const wantedKey = wanted.join(",")

  useEffect(() => {
    const map = entries.current
    for (const id of wantedKey ? wantedKey.split(",") : []) {
      if (map.has(id)) continue
      const open = openPageDoc(store, id, key, (e) => {
        console.error("Could not apply synced ink", e)
      })
      const entry: Entry = { open, ready: false, failed: false, undo: createPageUndoManager(open.doc) }
      map.set(id, entry)
      open.ready.then(
        () => {
          entry.ready = true
          setTick((t) => t + 1)
          // A preloaded neighbour: compute its outlines while idle, so flipping to it only fills.
          if (id !== currentId)
            idle(() => {
              if (map.get(id) === entry) rendererFor(open.doc).warm(rendererFor(open.doc).modelOf(open.doc))
            })
        },
        (e: unknown) => {
          console.error("Could not open page", e)
          entry.failed = true
          setTick((t) => t + 1)
        },
      )
    }
    const keep = new Set(wantedKey ? wantedKey.split(",") : [])
    for (const [id, entry] of map) {
      if (keep.has(id)) continue
      map.delete(id)
      release(store, id, entry, key)
    }
    // currentId is read only to skip warming the page about to be drawn anyway.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [store, wantedKey, key])

  useEffect(() => {
    const map = entries.current
    return () => {
      for (const [id, entry] of map) release(store, id, entry, key)
      map.clear()
    }
  }, [store, key])

  const current = currentId ? entries.current.get(currentId) : undefined
  return {
    doc: current?.ready ? current.open.doc : null,
    undo: current?.ready ? current.undo : null,
    failed: Boolean(current?.failed),
    /** Resolves when every edit made so far on every open page is saved. */
    flush: () => Promise.all([...entries.current.values()].map((e) => e.open.saved())).then(() => undefined),
  }
}

function idle(fn: () => void) {
  const ric = (window as { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number }).requestIdleCallback
  if (ric) ric(fn, { timeout: 1500 })
  else setTimeout(fn, 200)
}

function release(store: Store, id: string, entry: Entry, key: CryptoKey | undefined) {
  entry.undo.destroy()
  void entry.open
    .saved()
    .then(() => entry.open.close())
    .then(() => compactPageDoc(store, id, key ? { key } : {}))
    .catch((e: unknown) => console.error("Could not compact page", e))
}
