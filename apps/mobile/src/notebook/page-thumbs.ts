import { loadDoc, PageGeometry, pageSizeOf, writePageCache, type Stored, type Store } from "@personal/client"
import { ImageFormat, Skia, useTypeface } from "@shopify/react-native-skia"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { PixelRatio } from "react-native"
import { fromByteArray } from "react-native-quick-base64"
import { useLiveQuery } from "../data/use-live-query"
import { fontAssets } from "../theme/fonts"
import { useTheme } from "../theme/use-theme"
import { tokenReader } from "./ink-colours"
import { makeItemFonts, SkiaPage, type DrawContext } from "./skia-page"

/** Thumbnail width in screen points (the page strip). */
export const THUMB_WIDTH = 64

/**
 * A cheap fingerprint of a page's ink without opening its doc: the number of rows in its log and
 * the newest row id (UUIDv7, so the newest sorts last), plus the theme it was drawn in (as on the web).
 */
async function stateHash(store: Store, pageId: string, scheme: string): Promise<string> {
  const ids = (await store.db.doc_updates.where("note_id").equals(pageId).primaryKeys()) as string[]
  let last = ""
  for (const id of ids) if (id > last) last = id
  return `${ids.length}:${last}:${scheme}`
}

/** One page drawn small with Skia on the CPU, as PNG bytes. */
function drawThumb(page: Stored<"note_pages">, doc: Parameters<PageGeometry["modelOf"]>[0], ctx: DrawContext): Uint8Array | null {
  const geometry = new PageGeometry()
  const renderer = new SkiaPage(geometry)
  const model = geometry.modelOf(doc)
  const shapes = geometry.shapes(model)
  const { width_pt, height_pt } = pageSizeOf(page)
  const pr = Math.min(2, PixelRatio.get())
  const w = Math.round(THUMB_WIDTH * pr)
  const k = w / width_pt
  const h = Math.max(1, Math.round(height_pt * k))
  const surface = Skia.Surface.Make(w, h)
  if (!surface) return null
  const canvas = surface.getCanvas()
  const view = { x: 0, y: 0, zoom: k }
  canvas.scale(k, k)
  canvas.drawPicture(renderer.recordPaper(page, view, { w, h }, 1, ctx))
  canvas.drawPicture(renderer.recordContent({ model, shapes, overrides: null, itemBoxes: null }, page, ctx, null))
  surface.flush()
  return surface.makeImageSnapshot().encodeToBytes(ImageFormat.PNG)
}

/**
 * Page thumbnails for the strip (R1-4), cached in the device-only `page_cache` table so the
 * strip shows at once next time; the same rules as the web. Pages whose log changed since their
 * thumbnail was drawn are redrawn one at a time in the background. Never for a locked notebook.
 */
export function usePageThumbs(store: Store, note: Stored<"notes">, pages: readonly Stored<"note_pages">[]) {
  const t = useTheme()
  const typeface = useTypeface(fontAssets.PlusJakartaSans_500Medium)
  const ctx = useMemo<DrawContext>(() => ({ token: tokenReader(t.color), dark: t.scheme === "dark", fonts: makeItemFonts(typeface) }), [t.color, t.scheme, typeface])
  const [tick, setTick] = useState(0)
  const ids = pages.map((p) => p.id).join(",")
  const locked = Boolean(note.locked)

  const rows = useLiveQuery(async () => (locked || !ids ? [] : await store.db.page_cache.bulkGet(ids.split(","))), [store, ids, locked], [])
  const uris = useMemo(() => {
    const out = new Map<string, string>()
    for (const row of rows) {
      if (!row || !(row.thumb instanceof Uint8Array)) continue
      out.set(row.page_id, `data:image/png;base64,${fromByteArray(row.thumb)}`)
    }
    return out
  }, [rows])

  // Redraw stale thumbnails, one page at a time, once the fonts are in.
  useEffect(() => {
    if (locked || !ids || !typeface) return
    let live = true
    const byId = new Map(pages.map((p) => [p.id, p]))
    void (async () => {
      for (const id of ids.split(",")) {
        if (!live) return
        const page = byId.get(id)
        if (!page) continue
        try {
          const hash = await stateHash(store, id, t.scheme)
          const row = await store.db.page_cache.get(id)
          if (row?.state_hash === hash) continue
          const doc = await loadDoc(store, id)
          const bytes = drawThumb(page, doc, ctx)
          doc.destroy()
          if (!live || !bytes) continue
          await writePageCache(store, { page_id: id, state_hash: hash, thumb: bytes, updated_at: Date.now() })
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
  }, [store, ids, locked, tick, ctx, pages.map((p) => `${p.paper}${p.paper_spacing_pt ?? ""}${p.paper_colour ?? ""}`).join()])

  // Remote ink for these pages: check again.
  useEffect(() => {
    const set = new Set(ids.split(","))
    return store.onRemoteDocs((docIds) => {
      if (docIds.some((d) => set.has(d))) setTick((n) => n + 1)
    })
  }, [store, ids])

  // Local edits: check again a moment after drawing stops.
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const changed = useCallback(() => {
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => setTick((n) => n + 1), 1200)
  }, [])
  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), [])

  return { uris, changed }
}
