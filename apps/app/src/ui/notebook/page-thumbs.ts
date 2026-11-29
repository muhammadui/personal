import { liveQuery, loadDoc, pageRenderModel, writePageCache, type Stored, type Store } from "@personal/client"
import { useCallback, useEffect, useRef, useState } from "react"
import { isDarkTheme } from "./ink-colours"
import { renderPageToCanvas } from "./page-renderer"

/** Thumbnail width in CSS pixels (the page strip). */
export const THUMB_CSS_WIDTH = 88

/**
 * A cheap fingerprint of a page's ink without opening its doc: the number of rows in its log and
 * the newest row id (UUIDv7, so the newest sorts last), plus the theme the thumbnail was drawn in.
 */
async function stateHash(store: Store, pageId: string): Promise<string> {
  const ids = (await store.db.doc_updates.where("note_id").equals(pageId).primaryKeys()) as string[]
  let last = ""
  for (const id of ids) if (id > last) last = id
  return `${ids.length}:${last}:${isDarkTheme() ? "dark" : "light"}`
}

function toBlob(canvas: HTMLCanvasElement): Promise<Blob | null> {
  return new Promise((resolve) => {
    try {
      canvas.toBlob((b) => resolve(b), "image/webp", 0.82)
    } catch {
      resolve(null)
    }
  })
}

/**
 * Page thumbnails for the strip (R1-4), cached in the device-only `page_cache` table so the
 * strip shows at once next time. Pages whose log changed since their thumbnail was drawn are
 * redrawn one at a time in the background. Never for a locked notebook: nothing is drawn or
 * written, and `writePageCache` refuses anyway (plan 7.1).
 */
export function usePageThumbs(store: Store, note: Stored<"notes">, pages: readonly Stored<"note_pages">[]) {
  const [urls, setUrls] = useState<Map<string, string>>(new Map())
  const [tick, setTick] = useState(0)
  const ids = pages.map((p) => p.id).join(",")
  const locked = Boolean(note.locked)

  // Cached thumbnails → object URLs.
  useEffect(() => {
    if (locked || !ids) {
      setUrls(new Map())
      return
    }
    const made: string[] = []
    const sub = liveQuery(() => store.db.page_cache.bulkGet(ids.split(","))).subscribe({
      next: (rows) => {
        const next = new Map<string, string>()
        for (const row of rows) {
          if (!row) continue
          const blob = row.thumb instanceof Blob ? row.thumb : new Blob([row.thumb as BlobPart], { type: "image/webp" })
          const url = URL.createObjectURL(blob)
          made.push(url)
          next.set(row.page_id, url)
        }
        setUrls(next)
      },
      error: (e: unknown) => console.error("Could not read thumbnails", e),
    })
    return () => {
      sub.unsubscribe()
      // Let the <img> elements switch first.
      setTimeout(() => made.forEach((u) => URL.revokeObjectURL(u)), 2000)
    }
  }, [store, ids, locked])

  // Redraw stale thumbnails, one page at a time.
  useEffect(() => {
    if (locked || !ids) return
    let live = true
    const byId = new Map(pages.map((p) => [p.id, p]))
    void (async () => {
      for (const id of ids.split(",")) {
        if (!live) return
        const page = byId.get(id)
        if (!page) continue
        try {
          const hash = await stateHash(store, id)
          const row = await store.db.page_cache.get(id)
          if (row?.state_hash === hash) continue
          const doc = await loadDoc(store, id)
          const canvas = document.createElement("canvas")
          const dpr = Math.min(2, window.devicePixelRatio || 1)
          renderPageToCanvas(canvas, page, pageRenderModel(doc), THUMB_CSS_WIDTH, dpr)
          doc.destroy()
          const blob = await toBlob(canvas)
          if (!live || !blob) continue
          await writePageCache(store, { page_id: id, state_hash: hash, thumb: blob, updated_at: Date.now() })
        } catch (e) {
          console.error("Could not draw a page thumbnail", e)
        }
        await new Promise((r) => setTimeout(r, 30))
      }
    })()
    return () => {
      live = false
    }
    // `pages` is read through ids and the paper fields below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [store, ids, locked, tick, pages.map((p) => `${p.paper}${p.paper_spacing_pt ?? ""}${p.paper_colour ?? ""}`).join()])

  // Remote ink for these pages, or a theme change: check again.
  useEffect(() => {
    const set = new Set(ids.split(","))
    const off = store.onRemoteDocs((docIds) => {
      if (docIds.some((d) => set.has(d))) setTick((t) => t + 1)
    })
    const mo = new MutationObserver(() => setTick((t) => t + 1))
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] })
    return () => {
      off()
      mo.disconnect()
    }
  }, [store, ids])

  // Local edits: check again a moment after drawing stops.
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const changed = useCallback(() => {
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => setTick((t) => t + 1), 1200)
  }, [])
  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), [])

  return { urls, changed }
}
