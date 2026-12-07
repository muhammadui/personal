import { docPlainText, openNoteDoc, watchNoteText, type NoteAutosave, type OpenDoc, type Store } from "@personal/client"
import { useEffect, useRef, useState } from "react"

export type NoteDocState =
  | { status: "loading" }
  | { status: "failed" }
  | { status: "ready"; doc: OpenDoc["doc"]; empty: boolean }

/**
 * Opens a note's Y.Doc from the local store (decrypting with the key when it is locked) and keeps
 * its title and plain text up to date, exactly as the web editor does (note-editor.tsx and
 * note-body.tsx). `flush` writes a waiting title change at once (before leaving or backgrounding).
 */
export function useNoteDoc(store: Store, noteId: string, cryptoKey: CryptoKey | undefined): { state: NoteDocState; flush: () => Promise<void> } {
  const [state, setState] = useState<NoteDocState>({ status: "loading" })
  const autosave = useRef<NoteAutosave | null>(null)

  useEffect(() => {
    const handle = openNoteDoc(store, noteId, cryptoKey)
    let live = true
    let watcher: NoteAutosave | null = null
    setState({ status: "loading" })
    handle.ready.then(
      () => {
        if (!live) return
        watcher = watchNoteText(store, noteId, handle.doc)
        autosave.current = watcher
        setState({ status: "ready", doc: handle.doc, empty: docPlainText(handle.doc) === "" })
      },
      (e: unknown) => {
        console.error("Could not open note", e)
        if (live) setState({ status: "failed" })
      },
    )
    return () => {
      live = false
      autosave.current = null
      const closing = watcher
      // The title is written from the doc, so save it before the doc is closed.
      void (closing ? closing.close() : Promise.resolve()).finally(() => handle.close())
    }
  }, [store, noteId, cryptoKey])

  return { state, flush: () => autosave.current?.flush() ?? Promise.resolve() }
}
