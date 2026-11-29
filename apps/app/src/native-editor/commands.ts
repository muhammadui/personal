import type { Editor } from "@tiptap/core"
import type { EditorCommand, EditorFormatState } from "@personal/core"
import { hasHeaderRow } from "../ui/notes/table-header"

/** What the phone's toolbar shows as pressed; the same checks as the web toolbar (editor-toolbar.tsx). */
export function formatState(editor: Editor): EditorFormatState {
  const table = editor.isActive("table")
  return {
    heading: editor.isActive("heading", { level: 1 }),
    subheading: editor.isActive("heading", { level: 2 }),
    bold: editor.isActive("bold"),
    italic: editor.isActive("italic"),
    checklist: editor.isActive("taskList"),
    bulletList: editor.isActive("bulletList"),
    orderedList: editor.isActive("orderedList"),
    codeBlock: editor.isActive("codeBlock"),
    table,
    headerRow: table && hasHeaderRow(editor),
    empty: editor.isEmpty,
  }
}

/** Run a toolbar command, as the web toolbar and table bar do. */
export function runCommand(editor: Editor, command: EditorCommand): void {
  const chain = () => editor.chain().focus()
  switch (command) {
    case "heading":
      return void chain().toggleHeading({ level: 1 }).run()
    case "subheading":
      return void chain().toggleHeading({ level: 2 }).run()
    case "bold":
      return void chain().toggleBold().run()
    case "italic":
      return void chain().toggleItalic().run()
    case "checklist":
      return void chain().toggleList("taskList", "taskItem").run()
    case "bulletList":
      return void chain().toggleBulletList().run()
    case "orderedList":
      return void chain().toggleOrderedList().run()
    case "codeBlock":
      return void chain().toggleCodeBlock().run()
    case "insertTable":
      // No tables inside tables, as on the web.
      if (!editor.isActive("table")) chain().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()
      return
    case "addRowBefore":
      return void chain().addRowBefore().run()
    case "addRowAfter":
      return void chain().addRowAfter().run()
    case "addColumnBefore":
      return void chain().addColumnBefore().run()
    case "addColumnAfter":
      return void chain().addColumnAfter().run()
    case "deleteRow":
      return void chain().deleteRow().run()
    case "deleteColumn":
      return void chain().deleteColumn().run()
    case "toggleHeaderRow":
      return void chain().toggleHeaderRow().run()
    case "deleteTable":
      return void chain().deleteTable().run()
    case "focus":
      return void editor.commands.focus("end")
    case "blur":
      return void editor.commands.blur()
  }
}
