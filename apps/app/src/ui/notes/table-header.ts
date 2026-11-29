import type { Editor } from "@tiptap/core"

/** True when the table around the cursor starts with a header row. */
export function hasHeaderRow(editor: Editor): boolean {
  const { $from } = editor.state.selection
  for (let d = $from.depth; d > 0; d--) {
    const node = $from.node(d)
    if (node.type.name === "table") {
      const firstRow = node.firstChild
      if (!firstRow || firstRow.childCount === 0) return false
      let all = true
      firstRow.forEach((cell) => {
        if (cell.type.name !== "tableHeader") all = false
      })
      return all
    }
  }
  return false
}
