import fc from "fast-check"
import { describe, expect, it } from "vitest"
import { parseItem, pageItemSchema } from "./items"

const base = { x: 0, y: 0, w: 3000, h: 3000, rot: 0, layer: "under", z: "V" }

describe("page item schemas", () => {
  it("reads every kind this build knows", () => {
    expect(parseItem({ ...base, t: "sticky", text: "Buy milk", colour: "note-sand", font_pt: 16 })).toMatchObject({ t: "sticky", text: "Buy milk", colour: "note-sand" })
    expect(parseItem({ ...base, t: "text", text: "Heading", font_pt: 22, colour: "ink" })).toMatchObject({ t: "text", text: "Heading" })
    expect(parseItem({ ...base, t: "sticker", sticker: "star", colour: "warn" })).toMatchObject({ t: "sticker", sticker: "star" })
    expect(parseItem({ ...base, t: "image", att: "0193b4f0-0000-7000-8000-000000000000" })).toMatchObject({ t: "image" })
  })

  it("leaves out kinds it does not know, so an older app ignores newer items", () => {
    expect(parseItem({ ...base, t: "chart", data: [1, 2, 3] })).toBeNull()
    expect(parseItem({ ...base, t: "frame" })).toBeNull()
  })

  it("ignores fields a newer build adds", () => {
    const it = parseItem({ ...base, t: "sticky", text: "", colour: "note-mint", shadow: true, author: "x" })
    expect(it).not.toBeNull()
    expect(it).not.toHaveProperty("shadow")
  })

  it("fills the defaults the first notebook build left out (rot, layer)", () => {
    const { rot: _r, layer: _l, ...old } = base
    expect(parseItem({ ...old, t: "text", text: "a" })).toMatchObject({ rot: 0, layer: "over" })
  })

  it("refuses unreadable items instead of guessing", () => {
    expect(parseItem({ ...base, t: "sticky", text: "x" })).toBeNull() // a sticky needs its colour
    expect(parseItem({ ...base, t: "sticky", text: "x", colour: "#ff0000" })).toBeNull() // tokens only, never hex
    expect(parseItem({ ...base, t: "text", text: 5 })).toBeNull()
    expect(parseItem({ ...base, w: 0, t: "text", text: "" })).toBeNull()
    expect(parseItem({ ...base, x: Number.NaN, t: "text", text: "" })).toBeNull()
    expect(parseItem({ ...base, t: "sticker", sticker: "Not An Id" })).toBeNull()
    expect(parseItem({ ...base, t: "text", text: "x".repeat(10_001) })).toBeNull()
    expect(parseItem(null)).toBeNull()
    expect(parseItem("sticky")).toBeNull()
  })

  it("never throws on arbitrary input", () => {
    fc.assert(
      fc.property(fc.anything(), (raw) => {
        const r = parseItem(raw)
        if (r !== null) expect(pageItemSchema.safeParse(r).success).toBe(true)
      }),
      { numRuns: 500 },
    )
    fc.assert(
      fc.property(fc.record({ t: fc.constantFrom("text", "sticky", "sticker", "image", "x"), x: fc.anything(), w: fc.anything(), colour: fc.anything(), text: fc.anything() }), (raw) => {
        expect(() => parseItem({ ...base, ...raw })).not.toThrow()
      }),
      { numRuns: 500 },
    )
  })
})
