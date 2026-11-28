import StarterKit from "@tiptap/starter-kit"
import { TaskItem, TaskList } from "./task-list-extension"

/**
 * The note editor's content extensions (without Collaboration, which binds them to a Y.Doc).
 * Shared by the editor and by tests that check template content against the same schema.
 */
export const noteExtensions = [StarterKit.configure({ undoRedo: false }), TaskList, TaskItem]
