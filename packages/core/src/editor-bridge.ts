import { z } from "zod"

/**
 * Messages between the phone app and the note editor page in its WebView (N-B4). The phone owns
 * the note's Y.Doc in the local store; the page holds a copy bound to TipTap. Yjs updates cross
 * as base64 bytes in both directions. The page never touches the network or storage.
 */

/** Formatting commands the phone's toolbar sends; the page runs the matching TipTap command. */
export const EDITOR_COMMANDS = [
  "heading",
  "subheading",
  "bold",
  "italic",
  "checklist",
  "bulletList",
  "orderedList",
  "codeBlock",
  "insertTable",
  "addRowBefore",
  "addRowAfter",
  "addColumnBefore",
  "addColumnAfter",
  "deleteRow",
  "deleteColumn",
  "toggleHeaderRow",
  "deleteTable",
  "focus",
  "blur",
] as const
export type EditorCommand = (typeof EDITOR_COMMANDS)[number]

/** What the toolbar shows as pressed, and whether the table controls show. */
export const editorFormatState = z.object({
  heading: z.boolean(),
  subheading: z.boolean(),
  bold: z.boolean(),
  italic: z.boolean(),
  checklist: z.boolean(),
  bulletList: z.boolean(),
  orderedList: z.boolean(),
  codeBlock: z.boolean(),
  table: z.boolean(),
  headerRow: z.boolean(),
  empty: z.boolean(),
})
export type EditorFormatState = z.infer<typeof editorFormatState>

const base64 = z.string().regex(/^[A-Za-z0-9+/]*={0,2}$/, "base64")
const theme = z.enum(["light", "dark"])

/** Phone → page. */
export const nativeToEditorMessage = z.discriminatedUnion("type", [
  /** The whole doc state, sent each time the page says it is ready (also after a WebView reload). */
  z.object({ type: z.literal("init"), update: base64, editable: z.boolean(), theme, focus: z.boolean() }),
  z.object({ type: z.literal("update"), update: base64 }),
  z.object({ type: z.literal("command"), command: z.enum(EDITOR_COMMANDS) }),
  z.object({ type: z.literal("theme"), theme }),
  /** Ask the page to answer `flushed` with the same id: every edit it made before is then on the phone. */
  z.object({ type: z.literal("flush"), id: z.number().int() }),
])
export type NativeToEditorMessage = z.infer<typeof nativeToEditorMessage>

/** Page → phone. */
export const editorToNativeMessage = z.discriminatedUnion("type", [
  z.object({ type: z.literal("ready") }),
  z.object({ type: z.literal("update"), update: base64 }),
  z.object({ type: z.literal("state"), state: editorFormatState }),
  z.object({ type: z.literal("flushed"), id: z.number().int() }),
  z.object({ type: z.literal("error"), message: z.string().max(2000) }),
])
export type EditorToNativeMessage = z.infer<typeof editorToNativeMessage>
