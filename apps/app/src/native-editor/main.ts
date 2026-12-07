import "@fontsource-variable/plus-jakarta-sans/wght.css"
import "@fontsource/jetbrains-mono/latin-400.css"
import "./editor-page.css"
import { connectWebDoc } from "@personal/client/editor-bridge"
import type { EditorFormatState } from "@personal/core"
import { Editor } from "@tiptap/core"
import Collaboration from "@tiptap/extension-collaboration"
import * as Y from "yjs"
import { noteExtensions } from "../ui/notes/note-extensions"
import { formatState, runCommand } from "./commands"

/**
 * The note editor page that runs inside the phone app's WebView (N-B4). It is the web editor
 * (the same TipTap extensions, styles and Yjs binding) with the data left out: the note arrives
 * from the app as Yjs bytes and every edit goes straight back as bytes. The page has no network
 * access (its Content-Security-Policy allows none) and stores nothing.
 */

type NativeWindow = Window & {
  ReactNativeWebView?: { postMessage: (message: string) => void }
  /** Called by the app through `injectJavaScript`. */
  personalEditor?: { receive: (raw: string) => void }
}
const w = window as NativeWindow

const doc = new Y.Doc()
const root = document.getElementById("editor")!
const placeholder = document.getElementById("placeholder")!
let editor: Editor | null = null
let lastState = ""

const send = (raw: string) => w.ReactNativeWebView?.postMessage(raw)

const bridge = connectWebDoc({
  doc,
  send,
  onInit: ({ editable, theme, focus }) => {
    setTheme(theme)
    editor = new Editor({
      element: root,
      editable,
      extensions: [...noteExtensions, Collaboration.configure({ document: doc, field: "default" })],
      editorProps: { attributes: { class: "note-prose", "aria-label": "Note", spellcheck: "true", autocapitalize: "sentences" } },
      onCreate: ({ editor: e }) => report(e),
      onTransaction: ({ editor: e }) => report(e),
    })
    if (focus) editor.commands.focus("end")
  },
  onCommand: (command) => {
    if (editor) runCommand(editor, command)
  },
  onTheme: (theme) => setTheme(theme),
})

/** Send the toolbar state when it changes, and show "Untitled" while the note is empty. */
function report(e: Editor) {
  const state: EditorFormatState = formatState(e)
  placeholder.hidden = !state.empty
  const key = JSON.stringify(state)
  if (key === lastState) return
  lastState = key
  bridge.state(state)
}

function setTheme(theme: "light" | "dark") {
  document.documentElement.dataset.theme = theme
  document.documentElement.style.colorScheme = theme
}

/** Tapping below the last line puts the cursor at the end, as in a native text view. */
document.addEventListener("click", (event) => {
  if (!editor || !editor.isEditable) return
  if (event.target === document.body || event.target === document.documentElement || event.target === root) editor.commands.focus("end")
})

window.addEventListener("error", (event) => send(JSON.stringify({ type: "error", message: String(event.message).slice(0, 2000) })))

w.personalEditor = { receive: (raw) => bridge.receive(raw) }
bridge.ready()
