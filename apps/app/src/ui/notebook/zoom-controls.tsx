import { Maximize, Minus, Plus } from "lucide-react"

const ICON = { size: 18, strokeWidth: 2, "aria-hidden": true } as const

/** Zoom buttons in the whiteboard's corner (R1-8): out, the zoom level (back to 100%), in, and fit everything. */
export function ZoomControls({ zoom, onZoomIn, onZoomOut, onReset, onFit }: { zoom: number; onZoomIn: () => void; onZoomOut: () => void; onReset: () => void; onFit: () => void }) {
  return (
    <div role="group" aria-label="Zoom" className="popover nb-zoom" onPointerDown={(e) => e.stopPropagation()}>
      <button type="button" className="icon-btn icon-btn-plain" aria-label="Zoom out" title="Zoom out" onClick={onZoomOut}>
        <Minus {...ICON} />
      </button>
      <button type="button" className="btn btn-ghost nb-zoom-level" aria-label={`Zoom ${Math.round(zoom * 100)}%. Back to 100%`} title="Back to 100%" onClick={onReset}>
        {Math.round(zoom * 100)}%
      </button>
      <button type="button" className="icon-btn icon-btn-plain" aria-label="Zoom in" title="Zoom in" onClick={onZoomIn}>
        <Plus {...ICON} />
      </button>
      <button type="button" className="icon-btn icon-btn-plain" aria-label="Show everything" title="Show everything" onClick={onFit}>
        <Maximize {...ICON} />
      </button>
    </div>
  )
}
