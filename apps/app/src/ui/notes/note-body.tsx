import Collaboration from "@tiptap/extension-collaboration"
import { EditorContent, useEditor, type Editor } from "@tiptap/react"
import { useEffect, useRef, useState } from "react"
import type * as Y from "yjs"
import { fillFromTemplate, userTemplates, watchNoteText, type Store, type Stored } from "@personal/client"
import { useLiveQuery } from "../../data/use-live-query"
import { useTimeZone } from "../hooks/use-time-zone"
import { applyTemplate } from "./apply-template"
import { EditorToolbar } from "./editor-toolbar"
import { noteExtensions } from "./note-extensions"
import { templateById } from "./note-templates"
import { TemplatePicker } from "./template-picker"

/** What the note screen needs from the open editor: export, restore, and saving before a lock change. */
export type NoteApi = { doc: Y.Doc; editor: Editor; flush: () => Promise<void> }

type Props = { store: Store; noteId: string; doc: Y.Doc; onReady?: ((api: NoteApi | null) => void) | undefined }

/**
 * Tiptap bound to the note's Y.Doc. Writes the title and plain text back after a pause.
 * Locked notes never get plain text written (it would be stored and synced unencrypted).
 */
export function NoteBody({ store, noteId, doc, onReady }: Props) {
  const [empty, setEmpty] = useState(true)
  /** "Blank" hides the template choices until the note is emptied again. */
  const [blank, setBlank] = useState(false)
  const timeZone = useTimeZone()
  const flushRef = useRef<() => Promise<void>>(() => Promise.resolve())
  const own = useLiveQuery(() => userTemplates(store.db), [store], [] as Stored<"notes">[])
  const editor = useEditor(
    {
      extensions: [...noteExtensions, Collaboration.configure({ document: doc, field: "default" })],
      // Quick note (R0-6): a new, empty note opens ready to type.
      autofocus: doc.getXmlFragment("default").length === 0 ? "start" : false,
      editorProps: { attributes: { class: "note-prose", "aria-label": "Note", spellcheck: "true" } },
      onCreate: ({ editor: e }) => setEmpty(e.isEmpty),
      onUpdate: ({ editor: e }) => {
        setEmpty(e.isEmpty)
        if (!e.isEmpty) setBlank(false)
      },
    },
    [doc],
  )

  useEffect(() => {
    const autosave = watchNoteText(store, noteId, doc)
    const onHide = () => void autosave.flush()
    window.addEventListener("pagehide", onHide)
    flushRef.current = autosave.flush
    return () => {
      window.removeEventListener("pagehide", onHide)
      void autosave.close()
    }
  }, [doc, store, noteId])

  useEffect(() => {
    if (!editor || !onReady) return
    onReady({ doc, editor, flush: () => flushRef.current() })
    return () => onReady(null)
  }, [editor, doc, onReady])

  if (!editor) return null
  return (
    <div className="flex flex-col gap-3">
      <EditorToolbar editor={editor} />
      <div className="note-body relative">
        {empty ? (
          <p className="pointer-events-none absolute top-0 left-0 m-0 text-title-1" style={{ color: "var(--ink-faint)" }}>
            Untitled
          </p>
        ) : null}
        <EditorContent editor={editor} />
        {empty && !blank ? (
          // Clicks between and around the chips fall through to the empty editor below.
          <div className="pointer-events-none absolute top-[62px] right-0 left-0 [&_button]:pointer-events-auto">
            <TemplatePicker
              onPick={(id) => {
                if (!applyTemplate(editor, templateById(id), new Date(), timeZone)) setBlank(true)
              }}
              own={own}
              onPickOwn={(id) => {
                void fillFromTemplate(store, id, doc).then(
                  (r) => {
                    if (!r.ok) return console.warn(r.message)
                    // The cursor lands at the end of the title, as with the built-in templates.
                    const first = editor.state.doc.firstChild
                    editor.commands.focus(first?.isTextblock ? 1 + first.content.size : "start")
                  },
                  (e: unknown) => console.error("Could not use the template", e),
                )
              }}
            />
          </div>
        ) : null}
      </div>
    </div>
  )
}
