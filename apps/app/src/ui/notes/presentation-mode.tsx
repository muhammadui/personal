import { IconButton, cx, useOverlay } from "@personal/ui"
import { ChevronLeft, ChevronRight, X } from "lucide-react"
import { useEffect, useMemo, useRef, useState } from "react"
import { NoteBlocks, NoteInline } from "./note-doc-view"
import type { PmNode } from "./note-markdown"
import { splitSlides } from "./note-sections"

type Props = {
  open: boolean
  onClose: () => void
  /** The note as the editor showed it when presenting started. */
  doc: PmNode | null
}

/** A swipe must travel this far, and more sideways than up or down. */
const SWIPE_PX = 50
/** Page dots up to this many slides; a "3 / 20" counter beyond. */
const MAX_DOTS = 12

const NEXT_KEYS = new Set(["ArrowRight", "ArrowDown", "PageDown"])
const PREV_KEYS = new Set(["ArrowLeft", "ArrowUp", "PageUp"])

/**
 * Presentation mode (R0-8): the note full screen in large type, one section per slide (a new slide
 * at every heading). Arrow keys, Page Up/Down, Home/End, swipes and the on-screen buttons move
 * between slides; Esc or the close button ends it. Slides change with the page-change recipe
 * (cross-fade, 4px rise), which is instant under reduced motion.
 */
export function PresentationMode({ open, onClose, doc }: Props) {
  const { ref, visible, closing } = useOverlay(open)
  const slides = useMemo(() => (doc ? splitSlides(doc) : []), [doc])
  const [index, setIndex] = useState(0)
  const touch = useRef<{ x: number; y: number } | null>(null)

  useEffect(() => {
    if (open) setIndex(0)
  }, [open, doc])

  const count = slides.length
  const at = Math.min(index, Math.max(0, count - 1))

  // Keys are read on the document, so they keep working when a button that had focus is disabled.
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
  const slide = slides[at]!
  const go = (to: number) => setIndex(Math.max(0, Math.min(count - 1, to)))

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
        <div className="present-stage">
          <section key={at} className="present-slide page-enter" aria-roledescription="slide" aria-label={`Slide ${at + 1} of ${count}`}>
            {slide.heading ? (
              <h2 className="present-heading">
                <NoteInline nodes={slide.heading.content} />
              </h2>
            ) : null}
            {slide.blocks.length > 0 ? (
              <div className="note-doc present-body">
                <NoteBlocks nodes={slide.blocks} />
              </div>
            ) : null}
            {!slide.heading && slide.blocks.length === 0 ? <p className="present-heading t-faint">This note is empty</p> : null}
          </section>
        </div>
        {count > 1 ? (
          <div className="present-bar">
            <IconButton large label="Previous slide" disabled={at === 0} onClick={() => go(at - 1)}>
              <ChevronLeft size={20} strokeWidth={2} aria-hidden />
            </IconButton>
            {count <= MAX_DOTS ? (
              <span className="dots" aria-hidden>
                {slides.map((_, i) => (
                  <span key={i} className={cx("dot-i", i === at && "is-on")} />
                ))}
              </span>
            ) : null}
            <IconButton large label="Next slide" disabled={at === count - 1} onClick={() => go(at + 1)}>
              <ChevronRight size={20} strokeWidth={2} aria-hidden />
            </IconButton>
          </div>
        ) : null}
      </div>
    </dialog>
  )
}
