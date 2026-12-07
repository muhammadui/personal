import { decodePatch, parseItem } from "@personal/core"
import { describe, expect, it } from "vitest"
import * as Y from "yjs"
import { newSticker, newSticky, newTextBox, STICKY_COLOURS, wrapText } from "./items"
import {
  addItem,
  addStroke,
  copySelection,
  createPageUndoManager,
  deleteItem,
  deleteSelection,
  deriveSearchText,
  itemText,
  pageMaps,
  pageRenderModel,
  pasteClip,
  recolourSelection,
  setItemText,
  topItemZ,
  transformSelection,
  updateItem,
} from "./page-doc"
import { STICKERS, stickerFor } from "./stickers"
import { applyTemplate, WHITEBOARD_TEMPLATES } from "./templates"
import { penStroke, syncDocs } from "./test-ink"

const stroke = (doc: Y.Doc, x: number) => {
  const r = addStroke(doc, penStroke(x, 0))
  if (!r.ok) throw new Error(r.message)
  return r.value
}

describe("sticky notes and text boxes", () => {
  it("a sticky note is stored as an item and shows in the render model and search", () => {
    const doc = new Y.Doc()
    const key = addItem(doc, newSticky({ x: 0, y: 0 }, topItemZ(doc), "note-mint", "Buy milk"))
    const [it] = pageRenderModel(doc).items
    expect(it).toMatchObject({ key, t: "sticky", text: "Buy milk", colour: "note-mint", layer: "under", w: 3000, h: 3000, x: -1500 })
    expect(deriveSearchText(doc)).toBe("Buy milk")
  })

  it("concurrent move and edit of one sticky both survive; delete beats a concurrent edit", () => {
    const a = new Y.Doc()
    const b = new Y.Doc()
    const key = addItem(a, newSticky({ x: 0, y: 0 }, "V", "note-sand", "plan"))
    syncDocs(a, b)
    updateItem(a, key, { x: 5000, y: 6000 })
    setItemText(b, key, "plan trip")
    updateItem(b, key, { colour: "note-lilac" })
    syncDocs(a, b)
    for (const d of [a, b]) expect(pageRenderModel(d).items[0]).toMatchObject({ x: 5000, y: 6000, text: "plan trip", colour: "note-lilac" })
    deleteItem(a, key)
    setItemText(b, key, "plan trip now")
    syncDocs(a, b)
    expect(pageRenderModel(a).items).toEqual([])
    expect(pageRenderModel(b).items).toEqual([])
  })

  it("setItemText makes the smallest edit, so typing on two devices merges", () => {
    const a = new Y.Doc()
    const b = new Y.Doc()
    const key = addItem(a, newTextBox({ x: 0, y: 0 }, "V", "ink", "cat dog"))
    syncDocs(a, b)
    setItemText(a, key, "big cat dog")
    setItemText(b, key, "cat dog run")
    syncDocs(a, b)
    expect(pageRenderModel(a).items[0]!.text).toBe("big cat dog run")
    expect(pageRenderModel(b).items[0]!.text).toBe("big cat dog run")
    expect(itemText(a, key)).toBe("big cat dog run")
    expect(itemText(a, "missing")).toBeNull()
  })

  it("sizes never reach zero", () => {
    const doc = new Y.Doc()
    const key = addItem(doc, newSticky({ x: 0, y: 0 }, "V"))
    updateItem(doc, key, { w: -5, h: 0 })
    expect(pageRenderModel(doc).items[0]).toMatchObject({ w: 20, h: 20 })
  })

  it("new items stack on top", () => {
    const doc = new Y.Doc()
    addItem(doc, newSticky({ x: 0, y: 0 }, topItemZ(doc)))
    const second = addItem(doc, newSticky({ x: 0, y: 0 }, topItemZ(doc)))
    expect(pageRenderModel(doc).items.at(-1)!.key).toBe(second)
  })

  it("wraps text to the box width, keeping line breaks and breaking long words", () => {
    const measure = (s: string) => s.length * 10
    expect(wrapText("the quick brown fox", 100, measure)).toEqual(["the quick", "brown fox"])
    expect(wrapText("a\nb", 100, measure)).toEqual(["a", "b"])
    expect(wrapText("abcdefghijklmnop", 50, measure)).toEqual(["abcde", "fghij", "klmno", "p"])
    expect(wrapText("", 50, measure)).toEqual([""])
  })
})

describe("lasso operations", () => {
  it("a lasso move moves strokes and items together, in one undo step", () => {
    const doc = new Y.Doc()
    const um = createPageUndoManager(doc)
    const k = stroke(doc, 0)
    const i = addItem(doc, newSticky({ x: 1000, y: 1000 }, "V"))
    um.stopCapturing()
    transformSelection(doc, { strokes: [k], items: [i] }, [1, 0, 0, 1, 300, 400])
    expect(decodePatch(pageMaps(doc).patches.get(k))!.affine).toEqual([1, 0, 0, 1, 300, 400])
    expect(pageRenderModel(doc).items[0]).toMatchObject({ x: -500 + 300, y: -500 + 400 })
    um.undo()
    expect(pageMaps(doc).patches.get(k)).toBeUndefined()
    expect(pageRenderModel(doc).items[0]).toMatchObject({ x: -500, y: -500 })
  })

  it("resizing scales item boxes (and text when asked)", () => {
    const doc = new Y.Doc()
    const i = addItem(doc, newSticky({ x: 1500, y: 1500 }, "V"))
    transformSelection(doc, { strokes: [], items: [i] }, [2, 0, 0, 2, 0, 0], { scaleText: true })
    expect(pageRenderModel(doc).items[0]).toMatchObject({ x: 0, y: 0, w: 6000, h: 6000, font_pt: 32 })
  })

  it("recolour and delete a selection", () => {
    const doc = new Y.Doc()
    const k = stroke(doc, 0)
    const i = addItem(doc, newSticky({ x: 0, y: 0 }, "V"))
    recolourSelection(doc, { strokes: [k], items: [i] }, { ink: 2, item: "note-mint" })
    expect(pageRenderModel(doc).strokes[0]!.patch?.colour).toBe(2)
    expect(pageRenderModel(doc).items[0]!.colour).toBe("note-mint")
    deleteSelection(doc, { strokes: [k], items: [i] })
    expect(pageRenderModel(doc)).toEqual({ strokes: [], items: [] })
  })

  it("copy and paste makes new strokes and items with their cuts and patches, offset", () => {
    const doc = new Y.Doc()
    const k = stroke(doc, 0)
    transformSelection(doc, { strokes: [k], items: [] }, [1, 0, 0, 1, 50, 0])
    pageMaps(doc).cuts.set(`${k}/aaaaaaaa`, new Uint8Array([1, 10, 1, 0, 0]))
    const i = addItem(doc, newSticky({ x: 0, y: 0 }, "V", "note-sand", "copy me"))
    const clip = copySelection(doc, { strokes: [k], items: [i] })
    const r = pasteClip(doc, clip, 1000, 0)
    expect(r.ok).toBe(true)
    if (!r.ok) return
    const model = pageRenderModel(doc)
    expect(model.strokes).toHaveLength(2)
    const pasted = model.strokes.find((s) => s.key === r.value.strokes[0])!
    expect(pasted.patch?.affine).toEqual([1, 0, 0, 1, 1050, 0])
    expect(pasted.cuts).toHaveLength(1)
    expect(pasted.key > k).toBe(true) // pasted on top
    expect(model.items.map((x) => x.text)).toEqual(["copy me", "copy me"])
    expect(model.items.find((x) => x.key === r.value.items[0])!.x).toBe(-500)
  })
})

describe("templates and stickers", () => {
  it("every template lays out valid items and shapes, in one undo step", () => {
    for (const t of WHITEBOARD_TEMPLATES) {
      const doc = new Y.Doc()
      const um = createPageUndoManager(doc)
      applyTemplate(doc, t.id, { x: 0, y: 0 })
      const model = pageRenderModel(doc)
      if (t.id === "blank") {
        expect(model).toEqual({ strokes: [], items: [] })
        continue
      }
      expect(model.items.length + model.strokes.length).toBeGreaterThan(2)
      for (const [, m] of pageMaps(doc).items) {
        const raw: Record<string, unknown> = {}
        for (const [f, v] of m.entries()) raw[f] = v instanceof Y.Text ? v.toString() : v
        expect(parseItem(raw)).not.toBeNull()
      }
      um.undo()
      expect(pageRenderModel(doc)).toEqual({ strokes: [], items: [] })
    }
    const kanban = new Y.Doc()
    applyTemplate(kanban, "kanban", { x: 0, y: 0 })
    const texts = pageRenderModel(kanban).items.map((x) => x.text)
    expect(texts).toEqual(expect.arrayContaining(["To do", "Doing", "Done"]))
    expect(pageRenderModel(kanban).strokes.every((s) => s.stroke.tool === "rect")).toBe(true)
  })

  it("stickers have unique ids, draw from paths, and unknown ids fall back", () => {
    expect(new Set(STICKERS.map((s) => s.id)).size).toBe(STICKERS.length)
    expect(STICKERS.length).toBeGreaterThanOrEqual(16)
    for (const s of STICKERS) {
      expect(s.id).toMatch(/^[a-z0-9-]{1,32}$/)
      expect(s.paths.length).toBeGreaterThan(0)
      expect(s.colour).not.toMatch(/#/)
    }
    expect(stickerFor("not-a-sticker").id).toBe("unknown")
    const doc = new Y.Doc()
    addItem(doc, newSticker({ x: 0, y: 0 }, "V", "star"))
    expect(pageRenderModel(doc).items[0]).toMatchObject({ t: "sticker", sticker: "star", colour: "warn" })
    expect(STICKY_COLOURS.every((c) => !c.token.includes("#"))).toBe(true)
  })
})
