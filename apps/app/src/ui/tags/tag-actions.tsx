import { Button, Dialog, Field, List, RowButton, Sheet, TextInput } from "@personal/ui"
import { Pencil, Trash2 } from "lucide-react"
import { useState } from "react"
import { deleteTag, normaliseTagName, renameTag, type Stored } from "@personal/client"
import { useStore } from "../../data/session"
import { useToast } from "../shell/toast-provider"

type Props = { open: boolean; onClose: () => void; tag: Stored<"tags">; onDeleted: () => void }
type Step = null | "rename" | "delete"

const ICON = { size: 20, strokeWidth: 2, "aria-hidden": true } as const

/** A tag's More menu on the notes screen: rename it or delete it everywhere. */
export function TagActions({ open, onClose, tag, onDeleted }: Props) {
  const store = useStore()
  const { showToast } = useToast()
  const [step, setStep] = useState<Step>(null)
  const [name, setName] = useState(tag.name)
  const done = () => setStep(null)
  const go = (s: Step) => {
    onClose()
    setName(tag.name)
    setStep(s)
  }

  const remove = async () => {
    done()
    await deleteTag(store, tag.id)
    showToast({ message: `Deleted #${tag.name}` })
    onDeleted()
  }

  return (
    <>
      <Sheet open={open} onClose={onClose} label="Tag actions">
        <h2 className="t-title3">#{tag.name}</h2>
        <List>
          <RowButton icon={<Pencil {...ICON} />} label="Rename" chevron={false} onClick={() => go("rename")} />
          <button type="button" className="task row-btn" style={{ minHeight: 52, color: "var(--danger)" }} onClick={() => go("delete")}>
            <Trash2 {...ICON} />
            <span className="t-body-strong" style={{ fontWeight: 600, color: "inherit" }}>
              Delete tag
            </span>
          </button>
        </List>
      </Sheet>
      <Sheet open={step === "rename"} onClose={done} label="Rename tag">
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault()
            if (normaliseTagName(name)) void renameTag(store, tag.id, name)
            done()
          }}
        >
          <h2 className="t-title3">Rename tag</h2>
          <Field label="Name" htmlFor="rename-tag">
            <TextInput id="rename-tag" autoFocus value={name} maxLength={100} autoCapitalize="none" onChange={(e) => setName(e.target.value)} />
          </Field>
          <Button type="submit" variant="primary" size="xl" block disabled={!normaliseTagName(name)}>
            Save
          </Button>
        </form>
      </Sheet>
      <Dialog
        open={step === "delete"}
        onClose={done}
        title={`Delete #${tag.name}?`}
        actions={
          <>
            <Button variant="ghost" onClick={done}>
              Cancel
            </Button>
            <Button variant="danger" onClick={() => void remove()}>
              Delete tag
            </Button>
          </>
        }
      >
        The tag comes off every note and task. The notes and tasks stay.
      </Dialog>
    </>
  )
}
