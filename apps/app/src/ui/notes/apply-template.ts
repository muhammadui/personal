import type { Editor } from "@tiptap/core"
import { blockText } from "./note-sections"
import type { NoteTemplate } from "./note-templates"

/**
 * Put a template into an empty note through the open editor. The editor is bound to the note's
 * Y.Doc, so the content is saved and synced like typing (one Yjs update into the log and outbox).
 * Never replaces existing text. The cursor lands at the end of the title, ready to change it.
 */
export function applyTemplate(editor: Editor, template: NoteTemplate, now: Date, timeZone: string): boolean {
  const content = template.build(now, timeZone)
  if (!content) {
    editor.commands.focus("start")
    return false
  }
  if (!editor.isEmpty) return false
  const first = content.content?.[0]
  const titleEnd = 1 + (first ? blockText(first).length : 0)
  return editor.chain().setContent(content).focus(titleEnd).run()
}
