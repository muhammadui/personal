import { INK_DESIGN_TOKEN, PEN_COLOURS, STICKY_COLOURS, type RenderItem, type Selection } from "@personal/client"
import { AlignLeft, Copy, CopyPlus, Pencil, Trash2 } from "lucide-react"
import type { PointerEvent as ReactPointerEvent, ReactNode } from "react"
import type { Corner } from "./page-canvas"

type Box = { x: number; y: number; w: number; h: number }
type Action = "delete" | "copy" | "duplicate" | "straighten"

type Props = {
  /** The selection's box, in CSS pixels relative to the canvas. */
  box: Box
  /** While the right edge is dragged: the new width, in CSS pixels. */
  rewrapWidth: number | null
  selection: Selection
  items: readonly RenderItem[]
  /** The canvas size, to keep the bar inside it. */
  bounds: { w: number; h: number }
  onHandleDown: (e: ReactPointerEvent, kind: "resize" | "rewrap", corner: Corner) => void
  onHandleMove: (e: ReactPointerEvent) => void
  onHandleUp: () => void
  onAction: (a: Action) => void
  onRecolour: (ink: string | null, sticky: string | null) => void
  onEdit: (key: string) => void
}

const ICON = { size: 18, strokeWidth: 2, "aria-hidden": true } as const
const CORNERS: { corner: Corner; label: string; cursor: string }[] = [
  { corner: { left: true, top: true }, label: "Resize from top left", cursor: "nwse-resize" },
  { corner: { left: false, top: true }, label: "Resize from top right", cursor: "nesw-resize" },
  { corner: { left: true, top: false }, label: "Resize from bottom left", cursor: "nesw-resize" },
  { corner: { left: false, top: false }, label: "Resize from bottom right", cursor: "nwse-resize" },
]

function BarButton({ label, onClick, children, danger }: { label: string; onClick: () => void; children: ReactNode; danger?: boolean }) {
  return (
    <button type="button" className="icon-btn icon-btn-plain" aria-label={label} title={label} onClick={onClick} style={danger ? { color: "var(--danger)" } : undefined}>
      {children}
    </button>
  )
}

/**
 * The lasso selection (R1-5): a dashed box with corner handles to resize, a side handle to rewrap
 * handwriting to a new width (R1-6), and a bar of actions above it: colour, edit text,
 * straighten, duplicate, copy and delete. Drag inside the box to move it.
 */
export function SelectionBar({ box, rewrapWidth, selection, items, bounds, onHandleDown, onHandleMove, onHandleUp, onAction, onRecolour, onEdit }: Props) {
  const byKey = new Map(items.map((i) => [i.key, i]))
  const picked = selection.items.map((k) => byKey.get(k)).filter((x): x is RenderItem => Boolean(x))
  const stickies = picked.filter((i) => i.t === "sticky")
  const inkLike = selection.strokes.length > 0 || picked.some((i) => i.t === "text" || i.t === "sticker")
  const editable = selection.strokes.length === 0 && picked.length === 1 && (picked[0]!.t === "sticky" || picked[0]!.t === "text") ? picked[0]! : null
  const handwriting = selection.strokes.length >= 2

  const handle = (kind: "resize" | "rewrap", corner: Corner) => ({
    onPointerDown: (e: ReactPointerEvent) => onHandleDown(e, kind, corner),
    onPointerMove: (e: ReactPointerEvent) => onHandleMove(e),
    onPointerUp: () => onHandleUp(),
    onPointerCancel: () => onHandleUp(),
  })

  const barH = 52
  // Kept clear of the selection, so a press on the selection never lands on the bar.
  const gap = 14
  const above = box.y - barH - gap >= 0
  const barTop = above ? box.y - barH - gap : Math.min(bounds.h - barH, box.y + box.h + gap)
  const barLeft = Math.max(4, Math.min(box.x, bounds.w - 340))

  return (
    <>
      <div aria-hidden className="nb-sel-box" style={{ left: box.x - 4, top: box.y - 4, width: box.w + 8, height: box.h + 8 }} />
      {rewrapWidth !== null ? <div aria-hidden className="nb-sel-box" style={{ left: box.x, top: box.y - 4, width: rewrapWidth, height: box.h + 8, borderColor: "var(--text-accent)" }} /> : null}
      {CORNERS.map(({ corner, label, cursor }) => (
        <span
          key={label}
          role="button"
          tabIndex={-1}
          aria-label={label}
          className="nb-sel-handle"
          style={{ left: (corner.left ? box.x - 4 : box.x + box.w + 4) - 7, top: (corner.top ? box.y - 4 : box.y + box.h + 4) - 7, cursor }}
          {...handle("resize", corner)}
        />
      ))}
      {handwriting ? (
        <span
          role="button"
          tabIndex={-1}
          aria-label="Rewrap width"
          title="Drag to rewrap the writing to a new width"
          className="nb-sel-handle nb-sel-side"
          style={{ left: box.x + (rewrapWidth ?? box.w) + 4 - 5, top: box.y + box.h / 2 - 14 }}
          {...handle("rewrap", { left: false, top: false })}
        />
      ) : null}
      <div role="toolbar" aria-label="Selection" className="popover nb-sel-bar" style={{ left: barLeft, top: barTop }} onPointerDown={(e) => e.stopPropagation()}>
        {inkLike
          ? PEN_COLOURS.map((c) => (
              <button
                key={c.token}
                type="button"
                className="nb-swatch"
                aria-label={`Colour: ${c.label}`}
                title={c.label}
                onClick={() => onRecolour(c.token, null)}
                style={{ background: `var(--${INK_DESIGN_TOKEN[c.token]})`, boxShadow: "0 0 0 1px var(--line)" }}
              />
            ))
          : null}
        {stickies.length
          ? STICKY_COLOURS.map((c) => (
              <button
                key={c.token}
                type="button"
                className="nb-swatch"
                aria-label={`Note colour: ${c.label}`}
                title={c.label}
                onClick={() => onRecolour(null, c.token)}
                style={{ background: `var(--${c.token})`, boxShadow: stickies.every((s) => s.colour === c.token) ? "0 0 0 2px var(--brand-blue)" : "0 0 0 1px var(--line-control)" }}
              />
            ))
          : null}
        <span className="divider nb-tools-divider" aria-hidden />
        {editable ? (
          <BarButton label="Edit text" onClick={() => onEdit(editable.key)}>
            <Pencil {...ICON} />
          </BarButton>
        ) : null}
        {handwriting ? (
          <BarButton label="Straighten lines" onClick={() => onAction("straighten")}>
            <AlignLeft {...ICON} />
          </BarButton>
        ) : null}
        <BarButton label="Duplicate" onClick={() => onAction("duplicate")}>
          <CopyPlus {...ICON} />
        </BarButton>
        <BarButton label="Copy" onClick={() => onAction("copy")}>
          <Copy {...ICON} />
        </BarButton>
        <BarButton label="Delete" danger onClick={() => onAction("delete")}>
          <Trash2 {...ICON} />
        </BarButton>
      </div>
    </>
  )
}
