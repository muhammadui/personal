import { loadDoc, pageRenderModel, pageSizeOf, type PageRenderModel, type Stored, type Store } from "@personal/client"
import { IconButton, cx, useOverlay } from "@personal/ui"
import { ChevronLeft, ChevronRight, X } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { frameOf, PageRenderer, renderPageToCanvas } from "./page-renderer"

const SWIPE_PX = 50
const MAX_DOTS = 12
const NEXT_KEYS = new Set(["ArrowRight", "ArrowDown", "PageDown", " "])
const PREV_KEYS = new Set(["ArrowLeft", "ArrowUp", "PageUp"])

/** One page drawn read-only, as large as fits the stage. A whiteboard shows all its content. */
function StaticPage({ store, page, cryptoKey, label }: { store: Store; page: Stored<"note_pages">; cryptoKey: CryptoKey | undefined; label: string }) {
  const box = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const [loaded, setLoaded] = useState<{ model: PageRenderModel; renderer: PageRenderer; width_pt: number; height_pt: number } | null>(null)
  const [fit, setFit] = useState<{ w: number; h: number } | null>(null)

  useEffect(() => {
    let live = true
    void loadDoc(store, page.id, cryptoKey).then(
      (doc) => {
        const model = pageRenderModel(doc)
        doc.destroy()
        if (!live) return
        const renderer = new PageRenderer()
        const frame = frameOf(page, model, renderer)
        setLoaded({ model, renderer, width_pt: frame.width_pt, height_pt: frame.height_pt })
      },
      (e: unknown) => console.error("Could not show page", e),
    )
    return () => {
      live = false
    }
  }, [store, page, cryptoKey])

  const width_pt = loaded?.width_pt ?? pageSizeOf(page).width_pt
  const height_pt = loaded?.height_pt ?? pageSizeOf(page).height_pt
  useEffect(() => {
    const el = box.current
    if (!el) return
    const measure = () => {
      const k = Math.min(el.clientWidth / width_pt, el.clientHeight / height_pt)
      setFit({ w: Math.floor(width_pt * k), h: Math.floor(height_pt * k) })
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [width_pt, height_pt])

  useEffect(() => {
    if (!fit || !loaded || !canvas.current) return
    renderPageToCanvas(canvas.current, page, loaded.model, fit.w, Math.min(3, window.devicePixelRatio || 1), loaded.renderer)
  }, [page, loaded, fit])

  return (
    <div ref={box} className="flex h-full w-full items-center justify-center">
      {fit ? <canvas ref={canvas} role="img" aria-label={label} className="nb-sheet-page" style={{ width: fit.w, height: fit.h }} /> : null}
    </div>
  )
}

/**
 * Presentation mode for notebooks (R0-8): pages full screen, one at a time. Arrow keys, Page
 * Up/Down, Home/End, swipes and the buttons move; Esc or Close ends it. Pages change with the
 * page-change recipe, instant under reduced motion.
 */
export function NotebookPresentation({ open, onClose, store, pages, startAt, cryptoKey }: { open: boolean; onClose: () => void; store: Store; pages: readonly Stored<"note_pages">[]; startAt: number; cryptoKey: CryptoKey | undefined }) {
  const { ref, visible, closing } = useOverlay(open)
  const [index, setIndex] = useState(startAt)
  const touch = useRef<{ x: number; y: number } | null>(null)
  const count = pages.length
  const at = Math.min(index, Math.max(0, count - 1))

  useEffect(() => {
    if (open) setIndex(startAt)
  }, [open, startAt])

  useEffect(() => {
    if (!open || count === 0) return
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey || e.ctrlKey || e.metaKey) return
      let to: number | null = null
      if (NEXT_KEYS.has(e.key)) to = at + 1
      else if (PREV_KEYS.has(e.key)) to = at - 1
      else if (e.key === "Home") to = 0
      else if (e.key === "End") to = count - 1
      if (to === null) return
      e.preventDefault()
      setIndex(Math.max(0, Math.min(count - 1, to)))
    }
    document.addEventListener("keydown", onKey)
    return () => document.removeEventListener("keydown", onKey)
  }, [open, at, count])

  if (!visible || count === 0) return null
  const go = (to: number) => setIndex(Math.max(0, Math.min(count - 1, to)))
  const page = pages[at]!

  return (
    <dialog
      ref={ref}
      aria-label="Presentation"
      className={cx("overlay", closing && "is-closing")}
      onCancel={(e) => {
        e.preventDefault()
        onClose()
      }}
    >
      <div
        className="present"
        onTouchStart={(e) => {
          const t = e.touches[0]
          touch.current = e.touches.length === 1 && t ? { x: t.clientX, y: t.clientY } : null
        }}
        onTouchEnd={(e) => {
          const start = touch.current
          const t = e.changedTouches[0]
          touch.current = null
          if (!start || !t) return
          const dx = t.clientX - start.x
          const dy = t.clientY - start.y
          if (Math.abs(dx) >= SWIPE_PX && Math.abs(dx) > Math.abs(dy) * 1.5) go(dx < 0 ? at + 1 : at - 1)
        }}
      >
        <div className="present-bar">
          <IconButton plain large label="Close presentation" onClick={onClose}>
            <X size={20} strokeWidth={2} aria-hidden />
          </IconButton>
          <span className="t-meta" aria-hidden>
            {count > 1 ? `${at + 1} / ${count}` : null}
          </span>
        </div>
        <div className="present-stage" style={{ overflow: "hidden" }}>
          <section key={page.id} className="page-enter h-full w-full" aria-roledescription="slide" aria-label={`Page ${at + 1} of ${count}`}>
            <StaticPage store={store} page={page} cryptoKey={cryptoKey} label={`Page ${at + 1} of ${count}`} />
          </section>
        </div>
        {count > 1 ? (
          <div className="present-bar">
            <IconButton large label="Previous page" disabled={at === 0} onClick={() => go(at - 1)}>
              <ChevronLeft size={20} strokeWidth={2} aria-hidden />
            </IconButton>
            {count <= MAX_DOTS ? (
              <span className="dots" aria-hidden>
                {pages.map((p, i) => (
                  <span key={p.id} className={cx("dot-i", i === at && "is-on")} />
                ))}
              </span>
            ) : null}
            <IconButton large label="Next page" disabled={at === count - 1} onClick={() => go(at + 1)}>
              <ChevronRight size={20} strokeWidth={2} aria-hidden />
            </IconButton>
          </div>
        ) : null}
      </div>
    </dialog>
  )
}
