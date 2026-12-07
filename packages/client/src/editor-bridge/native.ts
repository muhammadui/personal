import type { EditorCommand, EditorFormatState } from "@personal/core"
import * as Y from "yjs"
import { decodeBytes, encodeBytes, FROM_EDITOR, parseEditorMessage, serialise } from "./protocol"

export type EditorTheme = "light" | "dark"

type Options = {
  /** The note's doc from `openNoteDoc`, after `ready`: its local edits already go to the log and outbox. */
  doc: Y.Doc
  /** Deliver a message to the page (WebView `injectJavaScript`). */
  send: (raw: string) => void
  theme: EditorTheme
  editable?: boolean
  /** Put the cursor in the note once it shows (a new, empty note). */
  focus?: boolean
  onState?: (state: EditorFormatState) => void
  onError?: (message: string) => void
}

export type NativeDocBridge = {
  /** Feed every message from the page (WebView `onMessage`). */
  receive: (raw: string) => void
  command: (command: EditorCommand) => void
  setTheme: (theme: EditorTheme) => void
  /**
   * Resolves once every edit the page made before this call has been applied to the doc (and so
   * handed to the store). Resolves after `timeoutMs` anyway, e.g. when the page is gone.
   */
  flush: (timeoutMs?: number) => Promise<void>
  close: () => void
}

/**
 * The phone side of the editor bridge. The doc in the shared store is the real one; the page
 * gets its whole state on `ready` and every later change as an update. Edits from the page are
 * applied to the doc with origin FROM_EDITOR, so `openNoteDoc` saves them (log + outbox in one
 * transaction, encrypted first for a locked note) and this bridge does not echo them back.
 */
export function connectNativeDoc({ doc, send, theme, editable = true, focus = false, onState, onError }: Options): NativeDocBridge {
  let pageReady = false
  let closed = false
  let currentTheme = theme
  let nextFlush = 1
  const flushes = new Map<number, () => void>()

  const post = (message: Parameters<typeof serialise>[0]) => {
    if (!closed) send(serialise(message))
  }

  const onUpdate = (update: Uint8Array, origin: unknown) => {
    // Before `ready` the page has nothing to apply to; `init` will carry the whole state.
    if (origin === FROM_EDITOR || !pageReady) return
    post({ type: "update", update: encodeBytes(update) })
  }
  doc.on("update", onUpdate)

  const report = (message: string) => (onError ? onError(message) : console.error(`[editor] ${message}`))

  return {
    receive(raw) {
      if (closed) return
      const parsed = parseEditorMessage(raw)
      if (!parsed.ok) return report(`Ignored a message from the editor: ${parsed.error}`)
      const m = parsed.message
      switch (m.type) {
        case "ready":
          pageReady = true
          post({ type: "init", update: encodeBytes(Y.encodeStateAsUpdate(doc)), editable, theme: currentTheme, focus })
          return
        case "update":
          try {
            Y.applyUpdate(doc, decodeBytes(m.update), FROM_EDITOR)
          } catch (e) {
            report(`Could not apply an edit from the editor: ${String(e)}`)
          }
          return
        case "state":
          onState?.(m.state)
          return
        case "flushed":
          flushes.get(m.id)?.()
          return
        case "error":
          report(m.message)
          return
      }
    },
    command(command) {
      if (pageReady) post({ type: "command", command })
    },
    setTheme(next) {
      currentTheme = next
      if (pageReady) post({ type: "theme", theme: next })
    },
    flush(timeoutMs = 1000) {
      if (!pageReady || closed) return Promise.resolve()
      const id = nextFlush++
      return new Promise<void>((resolve) => {
        const done = () => {
          clearTimeout(timer)
          flushes.delete(id)
          resolve()
        }
        const timer = setTimeout(done, timeoutMs)
        flushes.set(id, done)
        post({ type: "flush", id })
      })
    },
    close() {
      closed = true
      doc.off("update", onUpdate)
      for (const done of [...flushes.values()]) done()
    },
  }
}
