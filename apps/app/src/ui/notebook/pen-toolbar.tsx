import { HIGHLIGHTER_COLOURS, INK_DESIGN_TOKEN, PEN_COLOURS, STICKY_COLOURS, THICKNESS_LABELS, stickerFor, type Thickness } from "@personal/client"
import { cx } from "@personal/ui"
import { Eraser, Hand, Highlighter, LassoSelect, Pen, Ruler, Sticker, StickyNote, Type } from "lucide-react"
import type { ReactNode } from "react"
import type { CanvasTool, PenState } from "./pen-settings"
import { StickerIcon } from "./sticker-sheet"

const ICON = { size: 20, strokeWidth: 2, "aria-hidden": true } as const
type ToolDef = { id: CanvasTool; label: string; hint: string; icon: ReactNode }

const WRITE: ToolDef[] = [
  { id: "pen", label: "Pen", hint: "Pen: hold still at the end of a stroke to make a shape", icon: <Pen {...ICON} /> },
  { id: "highlighter", label: "Highlighter", hint: "Highlighter", icon: <Highlighter {...ICON} /> },
  { id: "eraser", label: "Eraser", hint: "Eraser", icon: <Eraser {...ICON} /> },
  { id: "ruler", label: "Ruler", hint: "Ruler: draw straight lines (Shift snaps the angle)", icon: <Ruler {...ICON} /> },
  { id: "lasso", label: "Select", hint: "Select: loop around ink or notes to move, resize, recolour or copy them", icon: <LassoSelect {...ICON} /> },
]
const ADD: ToolDef[] = [
  { id: "sticky", label: "Sticky note", hint: "Sticky note: tap the page to add one", icon: <StickyNote {...ICON} /> },
  { id: "text", label: "Text box", hint: "Text box: tap the page to type", icon: <Type {...ICON} /> },
  { id: "sticker", label: "Sticker", hint: "Sticker: pick one, then tap the page", icon: <Sticker {...ICON} /> },
]
const HAND: ToolDef = { id: "hand", label: "Hand", hint: "Hand: drag to move around the board", icon: <Hand {...ICON} /> }
const DOT_PX: Record<Thickness, number> = { 1: 4, 2: 8, 3: 12 }

/** One line of help for the chosen tool, shown under the page. */
export const TOOL_HINTS: Record<CanvasTool, string> = {
  pen: "Hold the pen still at the end of a stroke to snap it to a line, box, circle, triangle or arrow. Scribble over ink to erase it.",
  highlighter: "Highlight over your writing. It stays see-through.",
  eraser: "Part erases what you touch. Whole erases whole strokes.",
  ruler: "Drag to draw a straight line. Hold Shift to snap the angle.",
  lasso: "Draw a loop around ink, notes or stickers, or tap one. Drag to move, use the corners to resize. Double-click a note to edit it.",
  hand: "Drag to move around. Pinch, or Ctrl and scroll, to zoom.",
  sticky: "Tap the page to add a sticky note, then type.",
  text: "Tap the page to add a text box, then type.",
  sticker: "Tap the page to place the sticker.",
}

function ToolButton({ t, pen, onChange, onSticker }: { t: ToolDef; pen: PenState; onChange: (c: Partial<PenState>) => void; onSticker?: () => void }) {
  const on = pen.tool === t.id
  return (
    <button
      type="button"
      className="icon-btn icon-btn-plain icon-btn-lg"
      aria-label={t.label}
      title={t.hint}
      aria-pressed={on}
      onClick={() => {
        onChange({ tool: t.id })
        if (t.id === "sticker") onSticker?.()
      }}
      style={{ background: on ? "var(--tint-blue)" : "transparent", color: on ? "var(--text-accent)" : "var(--ink-secondary)" }}
    >
      {t.icon}
    </button>
  )
}

/**
 * The notebook toolbar (DesktopDraw.dc.html): a floating bar, vertical beside the page on wide
 * screens and a row above it on phones. Writing tools (pen, highlighter, eraser, ruler), Select,
 * then things to add (sticky note, text box, sticker) and on a whiteboard the hand. Below them,
 * the chosen tool's options: colour and thickness, the eraser's part or whole, the note colour,
 * the sticker.
 */
export function PenToolbar({ pen, onChange, className, whiteboard = false, onStickers }: { pen: PenState; onChange: (change: Partial<PenState>) => void; className?: string; whiteboard?: boolean; onStickers?: () => void }) {
  const inking = pen.tool === "pen" || pen.tool === "highlighter" || pen.tool === "ruler" || pen.tool === "text"
  const colours = pen.tool === "highlighter" ? HIGHLIGHTER_COLOURS : PEN_COLOURS
  const colour = pen.tool === "highlighter" ? pen.highlighterColour : pen.penColour
  const thickness = pen.tool === "highlighter" ? pen.highlighterThickness : pen.tool === "eraser" ? pen.eraserThickness : pen.penThickness
  const setThickness = (t: Thickness) =>
    onChange(pen.tool === "highlighter" ? { highlighterThickness: t } : pen.tool === "eraser" ? { eraserThickness: t } : { penThickness: t })
  const sticker = stickerFor(pen.sticker)

  return (
    <div role="toolbar" aria-label="Pen tools" className={cx("popover nb-tools", className)}>
      <div className="nb-tools-group">
        {WRITE.map((t) => (
          <ToolButton key={t.id} t={t} pen={pen} onChange={onChange} />
        ))}
      </div>
      <span className="divider nb-tools-divider" aria-hidden />
      <div className="nb-tools-group" role="group" aria-label="Add">
        {ADD.map((t) => (
          <ToolButton key={t.id} t={t} pen={pen} onChange={onChange} {...(onStickers ? { onSticker: onStickers } : {})} />
        ))}
        {whiteboard ? <ToolButton t={HAND} pen={pen} onChange={onChange} /> : null}
      </div>
      {pen.tool === "eraser" ? (
        <>
          <span className="divider nb-tools-divider" aria-hidden />
          <div className="nb-tools-group" role="radiogroup" aria-label="Eraser">
            {(
              [
                ["partial", "Part", "Erase part of a stroke"],
                ["stroke", "Whole", "Erase whole strokes"],
              ] as const
            ).map(([mode, text, label]) => (
              <button
                key={mode}
                type="button"
                role="radio"
                aria-checked={pen.eraserMode === mode}
                aria-label={label}
                title={label}
                className="nb-size"
                onClick={() => onChange({ eraserMode: mode })}
                style={{ background: pen.eraserMode === mode ? "var(--surface-sunken)" : "transparent", fontSize: 12, fontWeight: 700, color: "var(--ink-secondary)" }}
              >
                {text}
              </button>
            ))}
          </div>
        </>
      ) : null}
      {inking ? (
        <>
          <span className="divider nb-tools-divider" aria-hidden />
          <div className="nb-tools-group" role="radiogroup" aria-label="Colour">
            {colours.map((c) => (
              <button
                key={c.token}
                type="button"
                role="radio"
                aria-checked={colour === c.token}
                aria-label={c.label}
                title={c.label}
                className="nb-swatch"
                onClick={() => onChange(pen.tool === "highlighter" ? { highlighterColour: c.token } : { penColour: c.token })}
                style={{
                  background: `var(--${INK_DESIGN_TOKEN[c.token]})`,
                  boxShadow: colour === c.token ? "0 0 0 2px var(--brand-blue)" : "0 0 0 1px var(--line)",
                  transform: colour === c.token ? "scale(1.1)" : "scale(1)",
                }}
              />
            ))}
          </div>
        </>
      ) : null}
      {pen.tool === "sticky" ? (
        <>
          <span className="divider nb-tools-divider" aria-hidden />
          <div className="nb-tools-group" role="radiogroup" aria-label="Note colour">
            {STICKY_COLOURS.map((c) => (
              <button
                key={c.token}
                type="button"
                role="radio"
                aria-checked={pen.stickyColour === c.token}
                aria-label={c.label}
                title={c.label}
                className="nb-swatch"
                onClick={() => onChange({ stickyColour: c.token })}
                style={{
                  background: `var(--${c.token})`,
                  boxShadow: pen.stickyColour === c.token ? "0 0 0 2px var(--brand-blue)" : "0 0 0 1px var(--line-control)",
                  transform: pen.stickyColour === c.token ? "scale(1.1)" : "scale(1)",
                }}
              />
            ))}
          </div>
        </>
      ) : null}
      {pen.tool === "sticker" ? (
        <>
          <span className="divider nb-tools-divider" aria-hidden />
          <div className="nb-tools-group">
            <button type="button" className="icon-btn icon-btn-plain icon-btn-lg" aria-label={`Sticker: ${sticker.label}. Choose another`} title="Choose a sticker" onClick={onStickers}>
              <StickerIcon id={sticker.id} size={26} />
            </button>
          </div>
        </>
      ) : null}
      {pen.tool === "pen" || pen.tool === "highlighter" || pen.tool === "eraser" || pen.tool === "ruler" ? (
        <>
          <span className="divider nb-tools-divider" aria-hidden />
          <div className="nb-tools-group" role="radiogroup" aria-label={pen.tool === "eraser" ? "Eraser size" : "Thickness"}>
            {([1, 2, 3] as const).map((t) => (
              <button
                key={t}
                type="button"
                role="radio"
                aria-checked={thickness === t}
                aria-label={THICKNESS_LABELS[t]}
                title={THICKNESS_LABELS[t]}
                className="nb-size"
                onClick={() => setThickness(t)}
                style={{ background: thickness === t ? "var(--surface-sunken)" : "transparent" }}
              >
                <span style={{ width: DOT_PX[t], height: DOT_PX[t], borderRadius: "var(--radius-full)", background: "var(--ink)" }} />
              </button>
            ))}
          </div>
        </>
      ) : null}
    </div>
  )
}
