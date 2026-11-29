import { encodeStroke, strokeSeq } from "@personal/core"
import { describe, expect, it } from "vitest"
import * as Y from "yjs"
import {
  addItem,
  addStroke,
  createPageUndoManager,
  cutStroke,
  deleteItem,
  deriveSearchText,
  editItemText,
  eraseStrokes,
  highestStrokeSeq,
  pageMaps,
  pageRenderModel,
  patchStrokes,
  removeOrphans,
  setPageOcr,
  updateItem,
} from "./page-doc"
import { containsBytes, penStroke, syncDocs } from "./test-ink"

const add = (doc: Y.Doc, x: number, y = 0) => {
  const r = addStroke(doc, penStroke(x, y))
  if (!r.ok) throw new Error(r.message)
  return r.value
}
const move = (dx: number) => [1, 0, 0, 1, dx, 0] as const

describe("page doc merge rules", () => {
  it("concurrent strokes union; erase wins over a concurrent move", () => {
    const a = new Y.Doc()
    const b = new Y.Doc()
    const k = add(a, 0)
    syncDocs(a, b)
    eraseStrokes(a, [k])
    patchStrokes(b, [k], { affine: move(100) })
    const ka = add(a, 50)
    const kb = add(b, 60)
    syncDocs(a, b)
    expect(pageRenderModel(a)).toEqual(pageRenderModel(b))
    expect(pageRenderModel(a).strokes.map((s) => s.key).sort()).toEqual([ka, kb].sort())
    // The orphan patch is still in the map, ignored by the model, and removed by compaction.
    expect(pageMaps(a).patches.has(k)).toBe(true)
    expect(removeOrphans(a)).toBe(1)
    syncDocs(a, b)
    expect(pageMaps(b).patches.has(k)).toBe(false)
  })

  it("partial erases on two devices union; two moves of one stroke end the same everywhere", () => {
    const a = new Y.Doc()
    const b = new Y.Doc()
    const k = add(a, 0)
    syncDocs(a, b)
    cutStroke(a, k, { radius: 20, points: [{ x: 10, y: 0 }] })
    cutStroke(b, k, { radius: 20, points: [{ x: 40, y: 0 }] })
    patchStrokes(a, [k], { affine: move(10) })
    patchStrokes(b, [k], { affine: move(-30), colour: 2 })
    syncDocs(a, b)
    const model = pageRenderModel(a)
    expect(model).toEqual(pageRenderModel(b))
    expect(model.strokes[0]!.cuts.map((c) => c.cut.points[0]!.x).sort()).toEqual([10, 40])
    expect([10, -30]).toContain(model.strokes[0]!.patch!.affine[4])
  })

  it("a stroke drawn after seeing another sorts above it, even across an erase that is undone", () => {
    const a = new Y.Doc()
    const b = new Y.Doc()
    const x = add(a, 0)
    for (let i = 0; i < 5; i++) add(a, i)
    syncDocs(a, b)
    const undo = createPageUndoManager(b)
    eraseStrokes(b, [...pageMaps(b).strokes.keys()])
    const y = add(b, 99) // drawn after seeing x (and after erasing everything)
    expect(strokeSeq(y)).toBeGreaterThan(strokeSeq(x))
    undo.undo() // undo the draw
    undo.undo() // undo the erase: x and the others come back
    const z = add(b, 77) // y is gone, but its key still counts
    expect(strokeSeq(z)).toBeGreaterThan(strokeSeq(y))
    syncDocs(a, b)
    const keys = pageRenderModel(a).strokes.map((s) => s.key)
    expect(keys.at(-1)).toBe(z)
    expect(keys).toContain(x)
    expect(keys).not.toContain(y)
  })

  it("undo of a draw deletes the key; undo of an erase restores the same bytes under the same key", () => {
    const doc = new Y.Doc()
    const undo = createPageUndoManager(doc)
    const k = add(doc, 0)
    const bytes = pageMaps(doc).strokes.get(k)!
    undo.undo()
    expect(pageMaps(doc).strokes.has(k)).toBe(false)
    undo.redo()
    eraseStrokes(doc, [k])
    expect(pageMaps(doc).strokes.has(k)).toBe(false)
    undo.undo()
    expect([...pageMaps(doc).strokes.get(k)!]).toEqual([...bytes])
  })

  it("text boxes merge letter by letter; deleting an item wins over a concurrent edit", () => {
    const a = new Y.Doc()
    const b = new Y.Doc()
    const t = addItem(a, { t: "text", x: 0, y: 0, w: 100, h: 20, z: "V", text: "Cells" })
    const s = addItem(a, { t: "sticker", x: 0, y: 0, w: 10, h: 10, z: "W", sticker: "star" })
    syncDocs(a, b)
    editItemText(a, t, 5, " divide")
    editItemText(b, t, 0, "All ")
    deleteItem(a, s)
    updateItem(b, s, { x: 500 })
    syncDocs(a, b)
    const model = pageRenderModel(a)
    expect(model).toEqual(pageRenderModel(b))
    expect(model.items.map((i) => i.text)).toEqual(["All Cells divide"])
  })

  it("search text is OCR then text boxes in z-order", () => {
    const doc = new Y.Doc()
    addItem(doc, { t: "text", x: 0, y: 0, w: 1, h: 1, z: "W", text: "second" })
    addItem(doc, { t: "text", x: 0, y: 0, w: 1, h: 1, z: "V", text: "first" })
    addItem(doc, { t: "image", x: 0, y: 0, w: 1, h: 1, z: "A", att: "x" })
    expect(deriveSearchText(doc)).toBe("first\nsecond")
    setPageOcr(doc, { v: 1, text: "mitosis notes", basis: "b", engine: "mlkit", lang: "en", at: "2026-11-28T10:00:00Z" })
    expect(deriveSearchText(doc)).toBe("mitosis notes\nfirst\nsecond")
  })

  it("refuses strokes once the page is full", () => {
    const doc = new Y.Doc()
    const big = penStroke(0, 0, 9_000)
    big.points = big.points.map((p, i) => ({ ...p, x: i * 3000, y: (i % 2) * 9000 }))
    let last: ReturnType<typeof addStroke> | null = null
    for (let i = 0; i < 40; i++) {
      last = addStroke(doc, big)
      if (!last.ok) break
    }
    expect(last && !last.ok && last.error).toBe("page_full")
  })
})

describe("garbage collection of erased strokes", () => {
  it("Y.mergeUpdates keeps an erased stroke's bytes; loading the doc and encodeStateAsUpdate drops them", () => {
    const doc = new Y.Doc()
    const updates: Uint8Array[] = []
    doc.on("update", (u: Uint8Array) => updates.push(u))
    const stroke = penStroke(123_457, 98_765, 40)
    const bytes = (encodeStroke(stroke) as { ok: true; value: Uint8Array }).value
    const r = addStroke(doc, stroke)
    add(doc, 5)
    eraseStrokes(doc, [r.ok ? r.value : ""])

    const merged = Y.mergeUpdates(updates)
    expect(containsBytes(merged, bytes)).toBe(true) // why compactNoteDoc's approach is not used for pages

    const loaded = new Y.Doc()
    Y.transact(loaded, () => {
      for (const u of updates) Y.applyUpdate(loaded, u)
    })
    const snapshot = Y.encodeStateAsUpdate(loaded)
    expect(containsBytes(snapshot, bytes)).toBe(false)
    expect(snapshot.length).toBeLessThan(merged.length)
    // The erased key is remembered, so the Lamport clock does not go back after compaction.
    const reloaded = new Y.Doc()
    Y.applyUpdate(reloaded, snapshot)
    expect(highestStrokeSeq(reloaded)).toBe(highestStrokeSeq(doc))
    expect(pageRenderModel(reloaded)).toEqual(pageRenderModel(doc))
  })
})
