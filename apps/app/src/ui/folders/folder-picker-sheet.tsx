import { List, Sheet } from "@personal/ui"
import { Check, FolderX } from "lucide-react"
import type { ReactNode } from "react"
import { useFolders } from "../hooks/use-folders"
import { FolderIcon } from "./folder-icon"

type Props = {
  open: boolean
  onClose: () => void
  title: string
  /** The current folder, or null for none / top level. */
  value: string | null
  /** Label of the "no folder" choice, e.g. "Not in a folder" or "Top level". */
  noneLabel: string
  /** Folders that cannot be picked (a folder and its own subfolders when moving it). */
  exclude?: Set<string>
  onPick: (folderId: string | null) => void
}

function Choice({ on, depth = 0, icon, label, onClick }: { on: boolean; depth?: number; icon: ReactNode; label: string; onClick: () => void }) {
  return (
    <button type="button" className="task row-btn" style={{ minHeight: 50, paddingLeft: 16 + depth * 28 }} aria-pressed={on} onClick={onClick}>
      {icon}
      <span className="task-body">
        <span className="t-body-strong truncate" style={{ fontWeight: 600 }}>
          {label}
        </span>
      </span>
      {on ? (
        <span className="fade-in flex" style={{ color: "var(--text-accent)" }}>
          <Check size={20} strokeWidth={2} aria-hidden />
        </span>
      ) : null}
    </button>
  )
}

/** Pick a folder from the tree, like the List picker in task detail. Picking closes it. */
export function FolderPickerSheet({ open, onClose, title, value, noneLabel, exclude, onPick }: Props) {
  const { tree } = useFolders()
  const pick = (id: string | null) => {
    onPick(id)
    onClose()
  }
  return (
    <Sheet open={open} onClose={onClose} label={title}>
      <h2 className="t-title3">{title}</h2>
      <div className="max-h-[60dvh] overflow-y-auto">
        <List>
          <Choice
            on={value === null}
            icon={
              <span className="flex" style={{ color: "var(--ink-muted)" }}>
                <FolderX size={20} strokeWidth={2} aria-hidden />
              </span>
            }
            label={noneLabel}
            onClick={() => pick(null)}
          />
          {tree
            .filter((n) => !exclude?.has(n.folder.id))
            .map((n) => (
              <Choice key={n.folder.id} on={value === n.folder.id} depth={n.depth} icon={<FolderIcon colour={n.folder.colour} size={20} />} label={n.folder.name} onClick={() => pick(n.folder.id)} />
            ))}
        </List>
      </div>
    </Sheet>
  )
}
