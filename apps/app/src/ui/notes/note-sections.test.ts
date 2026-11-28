import { describe, expect, it } from "vitest"
import type { PmNode } from "./note-markdown"
import { blockText, splitSlides, splitTitle } from "./note-sections"

const t = (text: string): PmNode => ({ type: "text", text })
const p = (text = ""): PmNode => (text ? { type: "paragraph", content: [t(text)] } : { type: "paragraph" })
const h = (level: number, text: string): PmNode => ({ type: "heading", attrs: { level }, content: [t(text)] })
const bullets = (...items: string[]): PmNode => ({ type: "bulletList", content: items.map((i) => ({ type: "listItem", content: [p(i)] })) })
const doc = (...content: PmNode[]): PmNode => ({ type: "doc", content })

const titles = (d: PmNode) => splitSlides(d).map((s) => (s.heading ? blockText(s.heading) : null))

const emptyTable: PmNode = { type: "table", content: [{ type: "tableRow", content: [{ type: "tableCell", content: [p()] }] }] }

describe("tables", () => {
  it("keep an empty table on its slide (the grid is something to show)", () => {
    const slides = splitSlides(doc(p("Budget"), h(2, "Costs"), emptyTable))
    expect(slides.map((s) => s.blocks.map((b) => b.type))).toEqual([[], ["table"]])
  })
})

describe("splitTitle", () => {
  it("takes the first line out of the body as the title", () => {
    const { title, body } = splitTitle(doc(p("Kickoff"), p("Agenda below"), bullets("One")), "ignored")
    expect(title).toBe("Kickoff")
    expect(body.map((b) => b.type)).toEqual(["paragraph", "bulletList"])
  })

  it("treats a heading as the first line too", () => {
    expect(splitTitle(doc(h(1, "Plan"), p("x")), "").title).toBe("Plan")
  })

  it("falls back to the stored title, then Untitled, when the note starts with something else", () => {
    const list = doc(bullets("Milk"))
    expect(splitTitle(list, "Shopping")).toEqual({ title: "Shopping", body: list.content })
    expect(splitTitle(doc(p(), p("x")), "  ").title).toBe("Untitled")
    expect(splitTitle(doc(), "").title).toBe("Untitled")
  })

  it("joins a title with line breaks into one line", () => {
    const first: PmNode = { type: "paragraph", content: [t("Line one"), { type: "hardBreak" }, t("line two")] }
    expect(splitTitle(doc(first), "").title).toBe("Line one line two")
  })
})

describe("splitSlides", () => {
  it("opens with the title and starts a slide at every heading", () => {
    const d = doc(p("Quarterly review"), p("Intro"), h(2, "Wins"), bullets("Shipped"), h(3, "Next"), p("Plan"))
    const slides = splitSlides(d)
    expect(titles(d)).toEqual(["Quarterly review", "Wins", "Next"])
    expect(slides[0]!.blocks.map(blockText)).toEqual(["Intro"])
    expect(slides[1]!.blocks.map((b) => b.type)).toEqual(["bulletList"])
    expect(slides[2]!.blocks.map(blockText)).toEqual(["Plan"])
  })

  it("keeps an untitled opening slide when the note starts with content", () => {
    const d = doc(bullets("a", "b"), h(1, "Next"))
    expect(titles(d)).toEqual([null, "Next"])
  })

  it("leaves out slides with nothing on them and trims blank lines", () => {
    const d = doc(p(), p(), h(2, ""), p(), h(2, "Real"), p(), p("Body"), p())
    const slides = splitSlides(d)
    expect(titles(d)).toEqual(["Real"])
    expect(slides[0]!.blocks.map(blockText)).toEqual(["Body"])
  })

  it("keeps a heading-only slide (a section title)", () => {
    expect(titles(doc(p("Talk"), h(1, "Part one"), h(1, "Part two"), p("x")))).toEqual(["Talk", "Part one", "Part two"])
  })

  it("keeps rules, which show something", () => {
    const slides = splitSlides(doc(h(1, "A"), { type: "horizontalRule" }))
    expect(slides[0]!.blocks).toHaveLength(1)
  })

  it("gives one empty slide for an empty note", () => {
    expect(splitSlides(doc())).toEqual([{ heading: null, blocks: [] }])
    expect(splitSlides(doc(p(), p()))).toEqual([{ heading: null, blocks: [] }])
  })

  it("loses no content: every non-empty block lands on exactly one slide", () => {
    const d = doc(p("T"), p("a"), h(2, "B"), p("b"), bullets("c"), h(2, "D"), { type: "codeBlock", content: [t("x = 1")] })
    const slides = splitSlides(d)
    const seen = slides.flatMap((s) => [...(s.heading ? [s.heading] : []), ...s.blocks])
    expect(seen).toEqual(d.content)
  })
})
