import { HIGHLIGHTER_COLOURS, INK_DESIGN_TOKEN, PEN_COLOURS, THICKNESS_LABELS, type InkTool, type Thickness } from "@personal/client"
import { cx } from "@personal/ui"
import { Eraser, Highlighter, Pen } from "lucide-react"
import type { ReactNode } from "react"
import type { PenState } from "./pen-settings"

const TOOLS: { id: InkTool; label: string; icon: ReactNode }[] = [
  { id: "pen", label: "Pen", icon: <Pen size={20} strokeWidth={2} aria-hidden /> },
  { id: "highlighter", label: "Highlighter", icon: <Highlighter size={20} strokeWidth={2} aria-hidden /> },
  { id: "eraser", label: "Eraser", icon: <Eraser size={20} strokeWidth={2} aria-hidden /> },
]
const DOT_PX: Record<Thickness, number> = { 1: 4, 2: 8, 3: 12 }

/**
 * Pen tools (DesktopDraw.dc.html): a floating toolbar, vertical beside the page on wide screens
 * and a row above it on phones. Tool, colour (design-token ink palette) and thickness; for the
 * eraser, part of a stroke or whole strokes.
 */
export function PenToolbar({ pen, onChange, className }: { pen: PenState; onChange: (change: Partial<PenState>) => void; className?: string }) {
  const colours = pen.tool === "highlighter" ? HIGHLIGHTER_COLOURS : PEN_COLOURS
  const colour = pen.tool === "highlighter" ? pen.highlighterColour : pen.penColour
  const thickness = pen.tool === "highlighter" ? pen.highlighterThickness : pen.tool === "eraser" ? pen.eraserThickness : pen.penThickness
  const setThickness = (t: Thickness) =>
    onChange(pen.tool === "highlighter" ? { highlighterThickness: t } : pen.tool === "eraser" ? { eraserThickness: t } : { penThickness: t })

  return (
    <div role="toolbar" aria-label="Pen tools" className={cx("popover nb-tools", className)}>
      <div className="nb-tools-group">
        {TOOLS.map((t) => (
          <button
            key={t.id}
            type="button"
            className="icon-btn icon-btn-plain icon-btn-lg"
            aria-label={t.label}
            title={t.label}
            aria-pressed={pen.tool === t.id}
            onClick={() => onChange({ tool: t.id })}
            style={{ background: pen.tool === t.id ? "var(--tint-blue)" : "transparent", color: pen.tool === t.id ? "var(--text-accent)" : "var(--ink-secondary)" }}
          >
            {t.icon}
          </button>
        ))}
      </div>
      <span className="divider nb-tools-divider" aria-hidden />
      {pen.tool === "eraser" ? (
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
      ) : (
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
      )}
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
    </div>
  )
}
