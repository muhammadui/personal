import { pageSizeOf, tabLabel, type Stored } from "@personal/client"
import { cx } from "@personal/ui"
import { Bookmark, Plus } from "lucide-react"
import { useState } from "react"

type Props = {
  pages: readonly Stored<"note_pages">[]
  currentId: string | null
  thumbs: Map<string, string>
  /** Show only bookmarked pages. */
  bookmarkedOnly: boolean
  onSelect: (id: string) => void
  onAdd: () => void
  /** Move a page to right after `after` (null = first). */
  onMove: (id: string, after: string | null) => void
  vertical?: boolean
  locked?: boolean
}

/**
 * The page strip (R1-4): cached thumbnails in page order, the page number and a bookmark mark.
 * Drag a thumbnail to reorder (the page menu has Move earlier / later for keyboards and touch).
 * A locked notebook shows numbered blank pages: no thumbnail is kept for it.
 */
export function PageStrip({ pages, currentId, thumbs, bookmarkedOnly, onSelect, onAdd, onMove, vertical = false, locked = false }: Props) {
  const [dragging, setDragging] = useState<string | null>(null)
  const [over, setOver] = useState<string | null>(null)
  const shown = pages.map((p, i) => ({ p, n: i + 1 })).filter(({ p }) => !bookmarkedOnly || p.bookmarked)

  const drop = (targetId: string) => {
    const from = pages.findIndex((p) => p.id === dragging)
    const to = pages.findIndex((p) => p.id === targetId)
    if (from < 0 || to < 0 || from === to || !dragging) return
    onMove(dragging, from < to ? targetId : (pages[to - 1]?.id ?? null))
  }

  return (
    <nav aria-label="Pages" className={cx("nb-strip", vertical && "nb-strip-vertical")}>
      {shown.map(({ p, n }) => {
        const size = pageSizeOf(p)
        const url = locked ? undefined : thumbs.get(p.id)
        return (
          <button
            key={p.id}
            type="button"
            className={cx("nb-thumb", p.id === currentId && "is-current", over === p.id && dragging !== p.id && "is-drop")}
            style={{ aspectRatio: `${size.width_pt} / ${size.height_pt}` }}
            aria-label={`Page ${n}${p.bookmarked ? ", bookmarked" : ""}${p.tab_colour ? `, ${(tabLabel(p.tab_colour) ?? "").toLowerCase()} tab` : ""}`}
            aria-current={p.id === currentId ? "page" : undefined}
            data-page-id={p.id}
            draggable={!locked}
            onClick={() => onSelect(p.id)}
            onDragStart={(e) => {
              setDragging(p.id)
              e.dataTransfer.effectAllowed = "move"
              e.dataTransfer.setData("text/plain", p.id)
            }}
            onDragOver={(e) => {
              if (!dragging) return
              e.preventDefault()
              setOver(p.id)
            }}
            onDragLeave={() => setOver((o) => (o === p.id ? null : o))}
            onDrop={(e) => {
              e.preventDefault()
              drop(p.id)
              setDragging(null)
              setOver(null)
            }}
            onDragEnd={() => {
              setDragging(null)
              setOver(null)
            }}
          >
            {url ? <img src={url} alt="" draggable={false} /> : null}
            {p.tab_colour ? <span className="nb-thumb-tab" aria-hidden style={{ background: `var(--${p.tab_colour}, var(--ink-muted))` }} /> : null}
            {p.bookmarked ? (
              <span className="nb-thumb-mark" aria-hidden>
                <Bookmark size={16} strokeWidth={2} fill="currentColor" />
              </span>
            ) : null}
            <span className="nb-thumb-num" aria-hidden>
              {n}
            </span>
          </button>
        )
      })}
      {!bookmarkedOnly ? (
        <button
          type="button"
          className="nb-thumb flex items-center justify-center"
          style={{ aspectRatio: `${pageSizeOf(pages[pages.length - 1] ?? {}).width_pt} / ${pageSizeOf(pages[pages.length - 1] ?? {}).height_pt}`, color: "var(--text-accent)", borderStyle: "dashed" }}
          aria-label="Add page"
          title="Add page"
          onClick={onAdd}
        >
          <Plus size={20} strokeWidth={2} aria-hidden />
        </button>
      ) : null}
      {bookmarkedOnly && shown.length === 0 ? <p className="t-meta px-1">No bookmarked pages.</p> : null}
    </nav>
  )
}
