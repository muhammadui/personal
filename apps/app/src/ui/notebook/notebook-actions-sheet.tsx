import { type Stored } from "@personal/client"
import { SegmentedControl, Sheet } from "@personal/ui"
import { FileDown, FolderInput, Lock, LockOpen, Presentation, Star, Trash2 } from "lucide-react"
import { CoverPicker } from "./paper-picker"
import { SENSITIVITY_OPTIONS, usePenState } from "./pen-settings"
import { SheetRow } from "./sheet-row"

const ICON = { size: 20, strokeWidth: 2, "aria-hidden": true } as const

type Props = {
  open: boolean
  onClose: () => void
  note: Stored<"notes">
  folderLabel: string
  pageCount: number
  onCover: (id: string) => void
  onPdf: () => void
  onPresent: () => void
  onMove: () => void
  onToggleFavourite: () => void
  onLock: () => void
  onRemoveLock: () => void
  onDelete: () => void
}

/** The notebook's More menu: cover, export to PDF, present, folder, lock, delete, and pen sensitivity. */
export function NotebookActionsSheet({ open, onClose, note, folderLabel, pageCount, onCover, onPdf, onPresent, onMove, onToggleFavourite, onLock, onRemoveLock, onDelete }: Props) {
  const [pen, setPen] = usePenState()
  const whiteboard = note.kind === "whiteboard"
  const noun = whiteboard ? "whiteboard" : "notebook"
  return (
    <Sheet open={open} onClose={onClose} label={`${whiteboard ? "Whiteboard" : "Notebook"} actions`}>
      <h2 className="t-title3">{note.title || (whiteboard ? "Untitled whiteboard" : "Untitled notebook")}</h2>
      {!whiteboard ? (
        <div className="field">
          <span className="field-label">Cover</span>
          <CoverPicker value={note.cover ?? "cover-navy"} onChange={onCover} />
        </div>
      ) : null}
      <div className="flex flex-col">
        <SheetRow icon={<FileDown {...ICON} />} label="Export to PDF" detail={`${pageCount} ${pageCount === 1 ? "page" : "pages"}, ink as vector lines`} onClick={onPdf} />
        <SheetRow icon={<Presentation {...ICON} />} label="Present" detail="Full screen, one page at a time" onClick={onPresent} />
        <SheetRow icon={<FolderInput {...ICON} />} label="Move to folder" detail={folderLabel || "Not in a folder"} onClick={onMove} />
        <SheetRow icon={<Star {...ICON} />} label={note.favourite ? "Remove from favourites" : "Add to favourites"} onClick={onToggleFavourite} />
        {note.locked ? (
          <SheetRow icon={<LockOpen {...ICON} />} label="Remove lock" detail={`Opens without a PIN on every device`} onClick={onRemoveLock} />
        ) : (
          <SheetRow icon={<Lock {...ICON} />} label={`Lock ${noun}`} detail="Ink is encrypted on this device" onClick={onLock} />
        )}
        <SheetRow icon={<Trash2 {...ICON} />} label={`Delete ${noun}`} detail="Moves to Trash for 30 days" danger onClick={onDelete} />
      </div>
      <div className="field pb-2">
        <span className="field-label">Pen pressure sensitivity</span>
        <SegmentedControl label="Pen pressure sensitivity" value={pen.sensitivity} options={SENSITIVITY_OPTIONS} onChange={(v) => setPen({ sensitivity: v })} />
        <span className="field-hint">For pens that sense pressure. This device only.</span>
      </div>
    </Sheet>
  )
}
