import {
  base64ToBytes,
  bytesToBase64,
  editorToNativeMessage,
  nativeToEditorMessage,
  type EditorToNativeMessage,
  type NativeToEditorMessage,
} from "@personal/core"

/** Transaction origin for updates the phone applies from the editor page (and so must not send back). */
export const FROM_EDITOR = "editor-page"
/** Transaction origin for updates the page applies from the phone. */
export const FROM_NATIVE = "native"

/** Bytes → the string that crosses the bridge. */
export const encodeBytes = (bytes: Uint8Array): string => bytesToBase64(bytes)
/** The string that crossed the bridge → bytes. */
export const decodeBytes = (value: string): Uint8Array => base64ToBytes(value)

export type Parsed<T> = { ok: true; message: T } | { ok: false; error: string }

function parse<T>(raw: string, schema: { safeParse: (v: unknown) => { success: true; data: T } | { success: false; error: { message: string } } }): Parsed<T> {
  let value: unknown
  try {
    value = JSON.parse(raw)
  } catch {
    return { ok: false, error: "Not JSON" }
  }
  const result = schema.safeParse(value)
  return result.success ? { ok: true, message: result.data } : { ok: false, error: result.error.message }
}

/** Validate a message from the editor page (rule 9: everything crossing a boundary is checked). */
export const parseEditorMessage = (raw: string): Parsed<EditorToNativeMessage> => parse(raw, editorToNativeMessage)
/** Validate a message from the phone. */
export const parseNativeMessage = (raw: string): Parsed<NativeToEditorMessage> => parse(raw, nativeToEditorMessage)

export const serialise = (message: EditorToNativeMessage | NativeToEditorMessage): string => JSON.stringify(message)
