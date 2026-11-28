import { Button, Field, Sheet, TextInput } from "@personal/ui"
import { useState, type FormEvent } from "react"
import { addFolder, renameFolder, type Stored } from "@personal/client"
import { useStore } from "../../data/session"
import { LIST_COLOURS } from "../lists/list-colours"

type Props = {
  open: boolean
  onClose: () => void
  /** Edit this folder's name and colour; leave out to create a new folder. */
  folder?: Stored<"folders"> | undefined
  /** Parent for a new folder (a subfolder). */
  parent?: Stored<"folders"> | undefined
  onCreated?: (id: string) => void
}

/** "New folder" / "Rename folder" sheet, the same shape as "New list" in PhoneLists: name and colour. */
export function FolderSheet({ open, onClose, folder, parent, onCreated }: Props) {
  const store = useStore()
  const [name, setName] = useState(folder?.name ?? "")
  const [colour, setColour] = useState(folder?.colour ?? LIST_COLOURS[0]!.value)
  const editing = Boolean(folder)
  const title = editing ? "Rename folder" : parent ? `New folder in ${parent.name}` : "New folder"

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!name.trim()) return
    if (folder) {
      await renameFolder(store, folder.id, name)
      if (colour !== folder.colour) await store.update("folders", folder.id, { colour })
      onClose()
      return
    }
    const id = await addFolder(store, name, { parentId: parent?.id ?? null, colour })
    setName("")
    onClose()
    onCreated?.(id)
  }

  return (
    <Sheet open={open} onClose={onClose} label={title}>
      <form onSubmit={(e) => void submit(e)} className="flex flex-col gap-4">
        <h2 className="t-title3">{title}</h2>
        <Field label="Name" htmlFor="folder-name">
          <TextInput id="folder-name" autoFocus value={name} maxLength={200} onChange={(e) => setName(e.target.value)} enterKeyHint="done" />
        </Field>
        <div className="field">
          <span className="field-label">Colour</span>
          <div role="group" aria-label="Colour" className="flex gap-2.5">
            {LIST_COLOURS.map((c) => (
              <button key={c.value} type="button" aria-label={c.label} aria-pressed={colour === c.value} className={`swatch ${colour === c.value ? "is-on" : ""}`} style={{ background: `var(--${c.value})` }} onClick={() => setColour(c.value)} />
            ))}
          </div>
        </div>
        <div className="flex gap-2.5">
          <Button size="xl" className="flex-1" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" size="xl" className="flex-[2]" disabled={!name.trim()}>
            {editing ? "Save" : "Create folder"}
          </Button>
        </div>
      </form>
    </Sheet>
  )
}
