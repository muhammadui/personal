import type { EditorCommand, EditorFormatState } from "@personal/core"
import * as Y from "yjs"
import type { EditorTheme } from "./native"
import { decodeBytes, encodeBytes, FROM_NATIVE, parseNativeMessage, serialise } from "./protocol"

type Options = {
  /** The page's own doc, bound to TipTap once `onInit` has run. */
  doc: Y.Doc
  /** Deliver a message to the phone (`window.ReactNativeWebView.postMessage`). */
  send: (raw: string) => void
  /** The first `init`: the doc now holds the note; mount the editor. Later inits only merge. */
  onInit: (opts: { editable: boolean; theme: EditorTheme; focus: boolean }) => void
  onCommand: (command: EditorCommand) => void
  onTheme: (theme: EditorTheme) => void
}

export type WebDocBridge = {
  /** Feed every message from the phone. */
  receive: (raw: string) => void
  /** Tell the phone the page has loaded; it answers with `init`. */
  ready: () => void
  state: (state: EditorFormatState) => void
  close: () => void
}

/**
 * The page side of the editor bridge. Holds no data of its own: the note arrives from the phone
 * as Yjs bytes, and every local edit goes back as bytes at once (the phone stores and syncs it).
 */
export function connectWebDoc({ doc, send, onInit, onCommand, onTheme }: Options): WebDocBridge {
  let initialised = false
  let closed = false
  const post = (message: Parameters<typeof serialise>[0]) => {
    if (!closed) send(serialise(message))
  }
  const fail = (message: string) => post({ type: "error", message: message.slice(0, 2000) })

  const onUpdate = (update: Uint8Array, origin: unknown) => {
    if (origin === FROM_NATIVE) return
    post({ type: "update", update: encodeBytes(update) })
  }
  doc.on("update", onUpdate)

  const apply = (value: string) => {
    try {
      Y.applyUpdate(doc, decodeBytes(value), FROM_NATIVE)
      return true
    } catch (e) {
      fail(`Could not apply the note: ${String(e)}`)
      return false
    }
  }

  return {
    receive(raw) {
      if (closed) return
      const parsed = parseNativeMessage(raw)
      if (!parsed.ok) return fail(`Ignored a message from the app: ${parsed.error}`)
      const m = parsed.message
      switch (m.type) {
        case "init":
          if (!apply(m.update)) return
          if (!initialised) {
            initialised = true
            onInit({ editable: m.editable, theme: m.theme, focus: m.focus })
          }
          return
        case "update":
          apply(m.update)
          return
        case "command":
          onCommand(m.command)
          return
        case "theme":
          onTheme(m.theme)
          return
        case "flush":
          // Updates are posted as they happen, and the channel keeps order: answering now is enough.
          post({ type: "flushed", id: m.id })
          return
      }
    },
    ready: () => post({ type: "ready" }),
    state: (state) => post({ type: "state", state }),
    close() {
      closed = true
      doc.off("update", onUpdate)
    },
  }
}
