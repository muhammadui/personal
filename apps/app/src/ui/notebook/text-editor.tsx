import { ITEM_LINE_HEIGHT, itemText, setItemText, updateItem, type RenderItem } from "@personal/client"
import { UNITS_PER_PT } from "@personal/core"
import { useEffect, useLayoutEffect, useRef, useState } from "react"
import type * as Y from "yjs"
import { ITEM_FONT, itemFontPt, itemPaddingPt } from "./item-draw"

type Props = {
  doc: Y.Doc
  item: RenderItem
  /** CSS pixels per point, and the point at the canvas's top-left corner. */
  cssPerPt: number
  origin: { x: number; y: number }
  /** Editing ended (Escape, Done or the field lost focus); `empty` when no text is left. */
  onDone: (empty: boolean) => void
}

/**
 * Typing into a sticky note or text box: a text field laid exactly over the item, in the same font
 * and size as the canvas draws it. Each change is written to the item's Y.Text as the smallest
 * edit, so typing on two devices merges letter by letter. A text box grows to fit its text.
 */
export function TextEditor({ doc, item, cssPerPt, origin, onDone }: Props) {
  const ref = useRef<HTMLTextAreaElement>(null)
  const [draft, setDraft] = useState(item.text ?? "")
  const written = useRef(item.text ?? "")

  // Someone else typed in this item (another device): show it. The doc is read directly, since
  // `item` is the canvas's last drawn snapshot and lags behind fast local typing.
  useEffect(() => {
    const live = itemText(doc, item.key) ?? ""
    if (live !== written.current) {
      written.current = live
      setDraft(live)
    }
  }, [doc, item.key, item.text])

  useEffect(() => {
    const el = ref.current
    if (!el) return
    el.focus()
    el.setSelectionRange(el.value.length, el.value.length)
  }, [item.key])

  const fontPx = itemFontPt(item) * cssPerPt
  const pad = itemPaddingPt(item) * cssPerPt
  const left = (item.x / UNITS_PER_PT - origin.x) * cssPerPt
  const top = (item.y / UNITS_PER_PT - origin.y) * cssPerPt
  const width = (item.w / UNITS_PER_PT) * cssPerPt
  const height = (item.h / UNITS_PER_PT) * cssPerPt

  // A text box grows to fit what is typed (sticky notes keep their size).
  useLayoutEffect(() => {
    const el = ref.current
    if (!el || item.t !== "text") return
    const need = el.scrollHeight
    if (need > height + 1) updateItem(doc, item.key, { h: Math.ceil((need / cssPerPt) * UNITS_PER_PT) })
  }, [draft, doc, item.key, item.t, height, cssPerPt])

  return (
    <textarea
      ref={ref}
      aria-label={item.t === "sticky" ? "Sticky note text" : "Text box"}
      className="nb-text-edit"
      value={draft}
      maxLength={10_000}
      placeholder={item.t === "sticky" ? "Write a note" : "Type here"}
      onChange={(e) => {
        const v = e.target.value
        setDraft(v)
        written.current = v
        setItemText(doc, item.key, v)
      }}
      onBlur={() => onDone(draft.trim() === "")}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault()
          ref.current?.blur()
        }
        e.stopPropagation()
      }}
      onPointerDown={(e) => e.stopPropagation()}
      style={{
        left,
        top,
        width,
        height,
        padding: pad,
        fontFamily: ITEM_FONT,
        fontWeight: 500,
        fontSize: fontPx,
        lineHeight: ITEM_LINE_HEIGHT,
        color: `var(--${item.t === "text" ? (item.colour ?? "ink") : "ink"})`,
      }}
    />
  )
}
