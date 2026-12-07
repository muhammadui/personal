import { STICKER_GRID, STICKER_STROKE, STICKERS, stickerFor } from "@personal/client"
import { Sheet } from "@personal/ui"

/** A built-in sticker drawn as SVG from the same paths the canvas and PDF use. */
export function StickerIcon({ id, size = 32, colour }: { id: string; size?: number; colour?: string }) {
  const s = stickerFor(id)
  const c = `var(--${colour ?? s.colour})`
  return (
    <svg width={size} height={size} viewBox={`0 0 ${STICKER_GRID} ${STICKER_GRID}`} aria-hidden fill={s.fill ? c : "none"} stroke={c} strokeWidth={STICKER_STROKE} strokeLinecap="round" strokeLinejoin="round">
      {s.paths.map((d, i) => (
        <path key={i} d={d} />
      ))}
    </svg>
  )
}

/** Choose a sticker (R1-7): the built-in set; the chosen one is placed with a tap on the page. */
export function StickerSheet({ open, onClose, value, onPick }: { open: boolean; onClose: () => void; value: string; onPick: (id: string) => void }) {
  return (
    <Sheet open={open} onClose={onClose} label="Stickers">
      <h2 className="t-title3">Stickers</h2>
      <p className="t-meta">Pick one, then tap the page to place it. Use Select to move, resize or recolour it.</p>
      <div role="radiogroup" aria-label="Sticker" className="nb-sticker-grid pb-4">
        {STICKERS.map((s) => (
          <button
            key={s.id}
            type="button"
            role="radio"
            aria-checked={value === s.id}
            className="nb-sticker-opt"
            onClick={() => {
              onPick(s.id)
              onClose()
            }}
          >
            <StickerIcon id={s.id} size={32} />
            {s.label}
          </button>
        ))}
      </div>
    </Sheet>
  )
}
