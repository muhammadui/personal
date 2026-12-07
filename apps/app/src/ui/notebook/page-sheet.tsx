import { setBookmark, setPaper, setTabColour, WHITEBOARD_TEMPLATES, type Stored, type WhiteboardTemplateId } from "@personal/client"
import { Sheet, Switch } from "@personal/ui"
import { ArrowDown, ArrowUp, Trash2 } from "lucide-react"
import { useStore } from "../../data/session"
import { PaperPicker } from "./paper-picker"
import { SheetRow } from "./sheet-row"
import { TabPicker } from "./tab-picker"

const ICON = { size: 20, strokeWidth: 2, "aria-hidden": true } as const

type Props = {
  open: boolean
  onClose: () => void
  page: Stored<"note_pages">
  number: number
  count: number
  whiteboard: boolean
  onMoveEarlier: () => void
  onMoveLater: () => void
  onDelete: () => void
  /** Whiteboards: lay out a template where you are looking. */
  onTemplate?: (id: WhiteboardTemplateId) => void
}

/** The current page's menu (R1-3, R1-4, R1-7, R1-8): paper, tab, bookmark, move, delete; on a whiteboard, paper and templates. */
export function PageSheet({ open, onClose, page, number, count, whiteboard, onMoveEarlier, onMoveLater, onDelete, onTemplate }: Props) {
  const store = useStore()
  return (
    <Sheet open={open} onClose={onClose} label={whiteboard ? "Board" : `Page ${number}`}>
      <h2 className="t-title3">{whiteboard ? "Board" : `Page ${number} of ${count}`}</h2>
      <div className="field">
        <span className="field-label">Paper</span>
        <PaperPicker value={page.paper} onChange={(paper) => void setPaper(store, page.id, { paper })} label="Paper for this page" />
      </div>
      {whiteboard && onTemplate ? (
        <div className="field pb-2">
          <span className="field-label">Add a template</span>
          <div className="grid grid-cols-2 gap-2">
            {WHITEBOARD_TEMPLATES.filter((t) => t.id !== "blank").map((t) => (
              <button
                key={t.id}
                type="button"
                className="nb-template-opt"
                onClick={() => {
                  onTemplate(t.id)
                  onClose()
                }}
              >
                <span className="t-body-strong">{t.label}</span>
                <span className="t-meta" style={{ fontSize: 12 }}>
                  {t.description}
                </span>
              </button>
            ))}
          </div>
          <span className="field-hint">Added in the middle of what you can see. Undo removes it.</span>
        </div>
      ) : null}
      {!whiteboard ? (
        <>
          <div className="field">
            <span className="field-label">Tab</span>
            <TabPicker value={page.tab_colour ?? null} onChange={(t) => void setTabColour(store, page.id, t)} />
            <span className="field-hint">A coloured tab shows on this page in the page strip.</span>
          </div>
          <div className="flex min-h-[56px] items-center justify-between gap-3">
            <span className="flex flex-col">
              <span className="t-body-strong">Bookmark</span>
              <span className="t-meta" style={{ fontSize: 12 }}>
                Find this page again from the bookmarks filter.
              </span>
            </span>
            <Switch checked={page.bookmarked} label="Bookmark this page" onChange={(on: boolean) => void setBookmark(store, page.id, on)} />
          </div>
          <div className="flex flex-col">
            <SheetRow icon={<ArrowUp {...ICON} />} label="Move earlier" disabled={number <= 1} onClick={onMoveEarlier} />
            <SheetRow icon={<ArrowDown {...ICON} />} label="Move later" disabled={number >= count} onClick={onMoveLater} />
            <SheetRow icon={<Trash2 {...ICON} />} label="Delete page" detail={count <= 1 ? "A notebook keeps at least one page." : "It moves to Trash with its ink."} danger disabled={count <= 1} onClick={onDelete} />
          </div>
        </>
      ) : null}
    </Sheet>
  )
}
