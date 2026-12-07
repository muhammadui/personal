import { COVERS, createNotebook, createWhiteboard, WHITEBOARD_TEMPLATES, type NotebookKind, type Paper, type WhiteboardTemplateId } from "@personal/client"
import { Button, Field, SegmentedControl, Sheet, TextInput } from "@personal/ui"
import { useEffect, useState, type FormEvent } from "react"
import { useStore } from "../../data/session"
import { CoverPicker, PaperPicker } from "./paper-picker"

type Props = {
  open: boolean
  onClose: () => void
  folderId: string | null
  onCreated: (noteId: string) => void
}

/** "New notebook": name, notebook or whiteboard, paper and cover. A4 portrait pages. */
export function NewNotebookSheet({ open, onClose, folderId, onCreated }: Props) {
  const store = useStore()
  const [title, setTitle] = useState("")
  const [kind, setKind] = useState<NotebookKind>("notebook")
  const [paper, setPaper] = useState<Paper>("lined")
  const [cover, setCover] = useState(COVERS[0]!.id)
  const [template, setTemplate] = useState<WhiteboardTemplateId>("blank")
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!open) return
    setTitle("")
    setKind("notebook")
    setPaper("lined")
    setCover(COVERS[0]!.id)
    setTemplate("blank")
    setBusy(false)
  }, [open])

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    try {
      const { noteId } =
        kind === "whiteboard"
          ? await createWhiteboard(store, { title: title.trim(), folderId, template })
          : await createNotebook(store, { kind, title: title.trim(), folderId, paper, cover })
      onClose()
      onCreated(noteId)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Sheet open={open} onClose={onClose} label="New notebook">
      <form onSubmit={(e) => void submit(e)} className="flex flex-col gap-4 pb-2">
        <h2 className="t-title3">{kind === "whiteboard" ? "New whiteboard" : "New notebook"}</h2>
        <SegmentedControl
          label="Kind"
          value={kind}
          options={[
            { value: "notebook", label: "Notebook" },
            { value: "whiteboard", label: "Whiteboard" },
          ]}
          onChange={setKind}
        />
        <Field label="Name" htmlFor="notebook-title">
          <TextInput id="notebook-title" autoFocus value={title} maxLength={200} placeholder={kind === "whiteboard" ? "Untitled whiteboard" : "Untitled notebook"} onChange={(e) => setTitle(e.target.value)} enterKeyHint="done" />
        </Field>
        {kind === "notebook" ? (
          <>
            <div className="field">
              <span className="field-label">Paper</span>
              <PaperPicker value={paper} onChange={setPaper} />
            </div>
            <div className="field">
              <span className="field-label">Cover</span>
              <CoverPicker value={cover} onChange={setCover} />
            </div>
          </>
        ) : (
          <div className="field">
            <span className="field-label" id="template-label">
              Start with
            </span>
            <div role="radiogroup" aria-labelledby="template-label" className="grid grid-cols-2 gap-2">
              {WHITEBOARD_TEMPLATES.map((t) => (
                <button key={t.id} type="button" role="radio" aria-checked={template === t.id} className="nb-template-opt" onClick={() => setTemplate(t.id)}>
                  <span className="t-body-strong">{t.label}</span>
                  <span className="t-meta" style={{ fontSize: 12 }}>
                    {t.description}
                  </span>
                </button>
              ))}
            </div>
            <span className="field-hint">An endless board for sticky notes, text and drawing. It syncs like any note.</span>
          </div>
        )}
        <div className="flex gap-2.5">
          <Button size="xl" className="flex-1" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" size="xl" className="flex-[2]" busy={busy}>
            {kind === "whiteboard" ? "Create whiteboard" : "Create notebook"}
          </Button>
        </div>
      </form>
    </Sheet>
  )
}
