import { Button, Dialog, List, RowButton, Sheet } from "@personal/ui"
import { FolderInput, FolderPlus, Pencil, Trash2 } from "lucide-react"
import { useState } from "react"
import { deleteFolder, descendantIds, moveFolder, type Stored } from "@personal/client"
import { useStore } from "../../data/session"
import { useFolders } from "../hooks/use-folders"
import { useToast } from "../shell/toast-provider"
import { FolderPickerSheet } from "./folder-picker-sheet"
import { FolderSheet } from "./folder-sheet"

type Props = {
  open: boolean
  onClose: () => void
  folder: Stored<"folders">
  onCreated: (id: string) => void
  onDeleted: () => void
}

type Step = null | "rename" | "subfolder" | "move" | "delete"

const ICON = { size: 20, strokeWidth: 2, "aria-hidden": true } as const

/** The folder's More menu: rename, new subfolder, move, delete (the List actions pattern). */
export function FolderActions({ open, onClose, folder, onCreated, onDeleted }: Props) {
  const store = useStore()
  const { folders } = useFolders()
  const { showToast } = useToast()
  const [step, setStep] = useState<Step>(null)
  const go = (s: Step) => {
    onClose()
    setStep(s)
  }
  const done = () => setStep(null)
  const parent = folders.find((f) => f.id === folder.parent_id)

  const remove = async () => {
    done()
    await deleteFolder(store, folder.id)
    showToast({ message: "Folder moved to Trash" })
    onDeleted()
  }

  return (
    <>
      <Sheet open={open} onClose={onClose} label="Folder actions">
        <h2 className="t-title3">{folder.name}</h2>
        <List>
          <RowButton icon={<Pencil {...ICON} />} label="Rename" chevron={false} onClick={() => go("rename")} />
          <RowButton icon={<FolderPlus {...ICON} />} label="New folder inside" chevron={false} onClick={() => go("subfolder")} />
          <RowButton icon={<FolderInput {...ICON} />} label="Move" value={parent?.name ?? "Top level"} onClick={() => go("move")} />
          <button type="button" className="task row-btn" style={{ minHeight: 52, color: "var(--danger)" }} onClick={() => go("delete")}>
            <Trash2 {...ICON} />
            <span className="t-body-strong" style={{ fontWeight: 600, color: "inherit" }}>
              Delete folder
            </span>
          </button>
        </List>
      </Sheet>
      {step === "rename" ? <FolderSheet open onClose={done} folder={folder} /> : null}
      {step === "subfolder" ? <FolderSheet open onClose={done} parent={folder} onCreated={onCreated} /> : null}
      {step === "move" ? (
        <FolderPickerSheet
          open
          onClose={done}
          title={`Move "${folder.name}"`}
          value={parent ? folder.parent_id! : null}
          noneLabel="Top level"
          exclude={descendantIds(folders, folder.id)}
          onPick={(id) => void moveFolder(store, folder.id, id)}
        />
      ) : null}
      <Dialog
        open={step === "delete"}
        onClose={done}
        title={`Delete "${folder.name}"?`}
        actions={
          <>
            <Button variant="ghost" onClick={done}>
              Cancel
            </Button>
            <Button variant="danger" onClick={() => void remove()}>
              Delete folder
            </Button>
          </>
        }
      >
        The folder, the folders inside it and their notes move to Trash. You can restore them for 30 days.
      </Dialog>
    </>
  )
}
