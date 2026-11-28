import { Editor, getSchema, type JSONContent } from "@tiptap/core"
import Collaboration from "@tiptap/extension-collaboration"
import { afterEach, describe, expect, it } from "vitest"
import * as Y from "yjs"
import { docPlainText } from "@personal/client"
import { noteExtensions } from "./note-extensions"

/**
 * R0-2 "Done when": tables merge between two offline devices. Each device is a Tiptap editor
 * bound to its own Y.Doc (like the app); they share a starting state, edit offline, then swap
 * their Yjs updates both ways (what the sync engine does) and must end up identical with both
 * devices' edits kept.
 */

const schema = getSchema(noteExtensions)
const editors: Editor[] = []
afterEach(() => {
  for (const e of editors.splice(0)) e.destroy()
})

function device(start?: Uint8Array) {
  const doc = new Y.Doc()
  if (start) Y.applyUpdate(doc, start)
  const editor = new Editor({ element: document.createElement("div"), extensions: [...noteExtensions, Collaboration.configure({ document: doc, field: "default" })] })
  editors.push(editor)
  return { doc, editor }
}

/** Swap everything each side has that the other lacks, until neither has anything new (fix-ups included). */
function exchange(a: Y.Doc, b: Y.Doc) {
  for (let i = 0; i < 5; i++) {
    const toB = Y.encodeStateAsUpdate(a, Y.encodeStateVector(b))
    const toA = Y.encodeStateAsUpdate(b, Y.encodeStateVector(a))
    Y.applyUpdate(b, toB, "remote")
    Y.applyUpdate(a, toA, "remote")
    if (equalState(a, b)) return
  }
}

function equalState(a: Y.Doc, b: Y.Doc): boolean {
  const sa = Y.encodeStateVector(a)
  const sb = Y.encodeStateVector(b)
  return sa.length === sb.length && sa.every((x, i) => x === sb[i])
}

/** Position just inside the paragraph of cell (row, col) of the first table. */
function cellPos(editor: Editor, row: number, col: number): number {
  let found = -1
  editor.state.doc.descendants((node, pos) => {
    if (found >= 0) return false
    if (node.type.name !== "table") return true
    let r = 0
    node.forEach((rowNode, rowOffset) => {
      let c = 0
      rowNode.forEach((_cell, cellOffset) => {
        if (r === row && c === col) found = pos + 1 + rowOffset + 1 + cellOffset + 2
        c++
      })
      r++
    })
    return false
  })
  if (found < 0) throw new Error(`No cell ${row},${col}`)
  return found
}

function typeIn(editor: Editor, row: number, col: number, text: string) {
  editor.chain().setTextSelection(cellPos(editor, row, col)).insertContent(text).run()
}

type Grid = { header: boolean; rows: string[][] }
function grid(json: JSONContent): Grid {
  const table = json.content?.find((n) => n.type === "table")
  if (!table) throw new Error("no table")
  const rows = (table.content ?? []).map((r) => (r.content ?? []).map((c) => (c.content ?? []).map((p) => (p.content ?? []).map((t) => t.text ?? "").join("")).join("\n")))
  return { header: table.content?.[0]?.content?.every((c) => c.type === "tableHeader") ?? false, rows }
}

/** A synced starting point: a title line and the default 3×3 table with a header row. */
function startingState(): Uint8Array {
  const { doc, editor } = device()
  editor.commands.setContent({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Budget" }] }] })
  editor.chain().focus("end").insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()
  return Y.encodeStateAsUpdate(doc)
}

describe("tables in notes", () => {
  it("inserts a 3×3 table with a header row by default", () => {
    const start = startingState()
    const { editor } = device(start)
    const g = grid(editor.getJSON())
    expect(g.header).toBe(true)
    expect(g.rows).toEqual([
      ["", "", ""],
      ["", "", ""],
      ["", "", ""],
    ])
    expect(() => schema.nodeFromJSON(editor.getJSON()).check()).not.toThrow()
  })

  it("two offline devices editing different cells converge with both edits", () => {
    const start = startingState()
    const laptop = device(start)
    const phone = device(start)
    // Offline: neither sees the other's edits yet.
    typeIn(laptop.editor, 0, 0, "Item")
    typeIn(laptop.editor, 1, 0, "Rent")
    typeIn(phone.editor, 0, 2, "Cost")
    typeIn(phone.editor, 2, 2, "40")
    exchange(laptop.doc, phone.doc)

    const a = laptop.editor.getJSON()
    const b = phone.editor.getJSON()
    expect(a).toEqual(b)
    expect(grid(a).rows).toEqual([
      ["Item", "", "Cost"],
      ["Rent", "", ""],
      ["", "", "40"],
    ])
    expect(docPlainText(laptop.doc)).toBe(docPlainText(phone.doc))
  })

  it("two devices typing in the same cell keep both texts", () => {
    const start = startingState()
    const laptop = device(start)
    const phone = device(start)
    typeIn(laptop.editor, 1, 1, "milk")
    typeIn(phone.editor, 1, 1, "eggs")
    exchange(laptop.doc, phone.doc)
    expect(laptop.editor.getJSON()).toEqual(phone.editor.getJSON())
    const cell = grid(laptop.editor.getJSON()).rows[1]![1]!
    expect(cell).toContain("milk")
    expect(cell).toContain("eggs")
  })

  it("a row added on one device and a cell edited on the other both survive", () => {
    const start = startingState()
    const laptop = device(start)
    const phone = device(start)
    laptop.editor.chain().setTextSelection(cellPos(laptop.editor, 2, 0)).addRowAfter().run()
    typeIn(laptop.editor, 3, 0, "New row")
    typeIn(phone.editor, 1, 1, "phone")
    exchange(laptop.doc, phone.doc)
    const a = laptop.editor.getJSON()
    expect(a).toEqual(phone.editor.getJSON())
    const g = grid(a)
    expect(g.rows).toHaveLength(4)
    expect(g.rows[1]![1]).toBe("phone")
    expect(g.rows[3]![0]).toBe("New row")
  })

  it("a column added on one device and a row on the other converge to a valid, rectangular table", () => {
    const start = startingState()
    const laptop = device(start)
    const phone = device(start)
    laptop.editor.chain().setTextSelection(cellPos(laptop.editor, 0, 2)).addColumnAfter().run()
    typeIn(laptop.editor, 0, 3, "Notes")
    phone.editor.chain().setTextSelection(cellPos(phone.editor, 2, 0)).addRowAfter().run()
    typeIn(phone.editor, 3, 0, "Water")
    exchange(laptop.doc, phone.doc)
    const a = laptop.editor.getJSON()
    expect(a).toEqual(phone.editor.getJSON())
    expect(() => schema.nodeFromJSON(a).check()).not.toThrow()
    const g = grid(a)
    expect(g.rows[0]![3]).toBe("Notes")
    expect(g.rows.some((r) => r[0] === "Water")).toBe(true)
    const widths = new Set(g.rows.map((r) => r.length))
    expect(widths.size).toBe(1)
  })

  it("header row on and off, rows and columns removed", () => {
    const { editor } = device(startingState())
    editor.chain().setTextSelection(cellPos(editor, 0, 0)).toggleHeaderRow().run()
    expect(grid(editor.getJSON()).header).toBe(false)
    editor.chain().setTextSelection(cellPos(editor, 0, 0)).toggleHeaderRow().run()
    expect(grid(editor.getJSON()).header).toBe(true)
    editor.chain().setTextSelection(cellPos(editor, 1, 1)).deleteRow().run()
    editor.chain().setTextSelection(cellPos(editor, 1, 1)).deleteColumn().run()
    expect(grid(editor.getJSON()).rows).toEqual([
      ["", ""],
      ["", ""],
    ])
  })
})
