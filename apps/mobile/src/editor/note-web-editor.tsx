import { connectNativeDoc, type NativeDocBridge, type OpenDoc } from "@personal/client"
import type { EditorCommand, EditorFormatState } from "@personal/core"
import { forwardRef, useEffect, useImperativeHandle, useRef, type ComponentType, type Ref } from "react"
import { WebView as RNWebView, type WebViewMessageEvent, type WebViewNavigation, type WebViewProps } from "react-native-webview"
import { useTheme } from "../theme/use-theme"
import { editorPageHtml } from "./generated/editor-page"

export type NoteWebEditorHandle = {
  command: (command: EditorCommand) => void
  /** Every edit typed so far is in the doc (and so on its way to the store). */
  flush: () => Promise<void>
}

type Props = {
  /** The note's doc from the shared store (`openNoteDoc`, after `ready`). */
  doc: OpenDoc["doc"]
  /** Put the cursor in the note when it shows (a new, empty note). */
  focus: boolean
  onState: (state: EditorFormatState) => void
}

/** The calls this screen makes on the WebView. */
type WebViewHandle = { injectJavaScript: (script: string) => void; reload: () => void }
// The package's class type defaults its extra props to `undefined`, which strict TypeScript turns
// into `never`; the props and the handle are typed here instead.
const WebView = RNWebView as unknown as ComponentType<WebViewProps & { ref?: Ref<WebViewHandle> }>

/** Only the bundled page itself may load; links and anything else never navigate the WebView. */
const isOwnPage = (url: string) => url === "about:blank" || url.startsWith("data:")

/**
 * The web editor (TipTap + Yjs) in a WebView, loaded from the page bundled with the app, so it
 * works offline. The WebView holds a copy of the doc for display and typing only: the real doc
 * is in the shared store, and updates cross as bytes (packages/client/src/editor-bridge).
 */
export const NoteWebEditor = forwardRef<NoteWebEditorHandle, Props>(function NoteWebEditor({ doc, focus, onState }, ref) {
  const t = useTheme()
  const web = useRef<WebViewHandle>(null)
  const bridge = useRef<NativeDocBridge | null>(null)
  const onStateRef = useRef(onState)
  onStateRef.current = onState
  const themeRef = useRef(t.scheme)
  const focusRef = useRef(focus)

  useEffect(() => {
    const b = connectNativeDoc({
      doc,
      theme: themeRef.current,
      focus: focusRef.current,
      send: (raw) => web.current?.injectJavaScript(`window.personalEditor&&window.personalEditor.receive(${JSON.stringify(raw)});true;`),
      onState: (s) => onStateRef.current(s),
      onError: (message) => console.warn(`[editor] ${message}`),
    })
    bridge.current = b
    return () => {
      bridge.current = null
      b.close()
    }
  }, [doc])

  useEffect(() => {
    themeRef.current = t.scheme
    bridge.current?.setTheme(t.scheme)
  }, [t.scheme])

  useImperativeHandle(ref, () => ({
    command: (c) => bridge.current?.command(c),
    flush: () => bridge.current?.flush() ?? Promise.resolve(),
  }))

  return (
    <WebView
      ref={web}
      testID="note-editor"
      source={{ html: editorPageHtml }}
      originWhitelist={["about:*", "data:*"]}
      onShouldStartLoadWithRequest={(req: WebViewNavigation) => isOwnPage(req.url)}
      onMessage={(e: WebViewMessageEvent) => bridge.current?.receive(e.nativeEvent.data)}
      // The page stores nothing and loads nothing (its CSP also forbids the network).
      domStorageEnabled={false}
      cacheEnabled={false}
      allowFileAccess={false}
      allowsLinkPreview={false}
      setSupportMultipleWindows={false}
      // Typing feel: no zoom, no iOS "Done" bar above the keyboard, focus without an extra tap.
      textZoom={100}
      hideKeyboardAccessoryView
      keyboardDisplayRequiresUserAction={false}
      automaticallyAdjustContentInsets={false}
      contentInsetAdjustmentBehavior="never"
      overScrollMode="never"
      // If the OS ends the page's process, reload it; the phone sends the whole note again.
      onContentProcessDidTerminate={() => web.current?.reload()}
      onRenderProcessGone={() => web.current?.reload()}
      style={{ flex: 1, backgroundColor: t.color.surface }}
      containerStyle={{ backgroundColor: t.color.surface }}
    />
  )
})
