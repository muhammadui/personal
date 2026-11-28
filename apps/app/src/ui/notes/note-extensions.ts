import { TableKit } from "@tiptap/extension-table"
import StarterKit from "@tiptap/starter-kit"
import { TaskItem, TaskList } from "./task-list-extension"

/**
 * The note editor's content extensions (without Collaboration, which binds them to a Y.Doc).
 * Shared by the editor and by tests that check template content against the same schema.
 * Tables (R0-2): the official TipTap table nodes. Column resizing is off: widths would be one
 * more thing to merge between devices, and cells size to their text instead.
 */
export const noteExtensions = [
  StarterKit.configure({ undoRedo: false }),
  TaskList,
  TaskItem,
  TableKit.configure({ table: { resizable: false, cellMinWidth: 96 } }),
]
