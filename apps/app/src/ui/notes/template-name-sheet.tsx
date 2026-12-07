import { Button, Field, Sheet, TextInput } from "@personal/ui"
import { MAX_TEMPLATE_NAME } from "@personal/client"
import { useState, type FormEvent } from "react"

type Props = {
  open: boolean
  onClose: () => void
  /** "Save as template" or "Rename template". */
  title: string
  /** The name the field starts with. */
  initial: string
  submitLabel: string
  onSubmit: (name: string) => Promise<void> | void
}

/** Name a template: used by "Save as template" and by Rename in Settings → Templates. */
export function TemplateNameSheet({ open, onClose, title, initial, submitLabel, onSubmit }: Props) {
  const [name, setName] = useState(initial)
  const [busy, setBusy] = useState(false)
  // Start from `initial` each time the sheet opens, but not when `initial` changes while it is
  // open: the note's title is saved a moment after typing, and that must not wipe the name typed here.
  const [wasOpen, setWasOpen] = useState(open)
  if (open !== wasOpen) {
    setWasOpen(open)
    if (open) setName(initial)
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!name.trim() || busy) return
    setBusy(true)
    try {
      await onSubmit(name.trim())
    } finally {
      setBusy(false)
    }
  }

  return (
    <Sheet open={open} onClose={onClose} label={title}>
      <form onSubmit={(e) => void submit(e)} className="flex flex-col gap-4">
        <h2 className="t-title3">{title}</h2>
        <Field label="Template name" htmlFor="template-name" hint="New notes can start from it. It doesn't show in your notes.">
          <TextInput id="template-name" autoFocus value={name} maxLength={MAX_TEMPLATE_NAME} onChange={(e) => setName(e.target.value)} enterKeyHint="done" />
        </Field>
        <div className="flex gap-2.5">
          <Button size="xl" className="flex-1" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" size="xl" className="flex-[2]" disabled={!name.trim() || busy}>
            {submitLabel}
          </Button>
        </div>
      </form>
    </Sheet>
  )
}
