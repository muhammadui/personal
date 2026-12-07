/**
 * The bridge between the phone app and the note editor page in its WebView (N-B4). Imported on
 * its own (`@personal/client/editor-bridge`) by the page, which must not pull in the store.
 */
export { connectNativeDoc, type EditorTheme, type NativeDocBridge } from "./native"
export { connectWebDoc, type WebDocBridge } from "./web"
export { decodeBytes, encodeBytes, FROM_EDITOR, FROM_NATIVE, parseEditorMessage, parseNativeMessage, serialise } from "./protocol"
