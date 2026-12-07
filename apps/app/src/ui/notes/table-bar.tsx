import { Button } from "@personal/ui"
import { useEditorState, type Editor } from "@tiptap/react"
import { BetweenHorizontalEnd, BetweenHorizontalStart, BetweenVerticalEnd, BetweenVerticalStart, Minus, PanelTop, Trash2 } from "lucide-react"
import type { ReactNode } from "react"
import { hasHeaderRow } from "./table-header"

const ICON = { size: 16, strokeWidth: 2, "aria-hidden": true } as const

type Action = { label: string; icon: ReactNode; run: () => boolean; pressed?: boolean }

/**
 * Table controls, shown while the cursor is in a table: add and remove rows and columns, the
 * header row on or off, delete the table. Labelled buttons so they read clearly on a phone; the
 * row scrolls sideways when it does not fit. Keyboard: Tab and Shift+Tab move between cells
 * (Tab in the last cell adds a row), arrow keys move across cell edges.
 */
export function TableBar({ editor }: { editor: Editor }) {
  const header = useEditorState({ editor, selector: ({ editor: e }) => hasHeaderRow(e) })
  const chain = () => editor.chain().focus()
  const actions: Action[] = [
    { label: "Row above", icon: <BetweenHorizontalStart {...ICON} />, run: () => chain().addRowBefore().run() },
    { label: "Row below", icon: <BetweenHorizontalEnd {...ICON} />, run: () => chain().addRowAfter().run() },
    { label: "Column left", icon: <BetweenVerticalStart {...ICON} />, run: () => chain().addColumnBefore().run() },
    { label: "Column right", icon: <BetweenVerticalEnd {...ICON} />, run: () => chain().addColumnAfter().run() },
    { label: "Delete row", icon: <Minus {...ICON} />, run: () => chain().deleteRow().run() },
    { label: "Delete column", icon: <Minus {...ICON} />, run: () => chain().deleteColumn().run() },
    { label: "Header row", icon: <PanelTop {...ICON} />, pressed: header, run: () => chain().toggleHeaderRow().run() },
    { label: "Delete table", icon: <Trash2 {...ICON} />, run: () => chain().deleteTable().run() },
  ]
  return (
    <div role="toolbar" aria-label="Table" className="table-bar order-first px-2 pt-1.5 md:order-none md:px-0 md:pt-1.5">
      {actions.map((a) => (
        <Button
          key={a.label}
          variant="ghost"
          size="sm"
          aria-pressed={a.pressed}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => a.run()}
          style={a.pressed ? { background: "var(--tint-blue)", color: "var(--text-accent)" } : undefined}
        >
          {a.icon}
          {a.label}
        </Button>
      ))}
    </div>
  )
}
