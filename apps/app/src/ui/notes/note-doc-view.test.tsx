import { cleanup, render } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"
import { NoteBlocks } from "./note-doc-view"
import type { PmNode } from "./note-markdown"

afterEach(cleanup)

const t = (text: string, marks: PmNode["marks"] = undefined): PmNode => (marks ? { type: "text", text, marks } : { type: "text", text })

describe("NoteBlocks", () => {
  it("renders headings, marks, lists, checklists, code and quotes", () => {
    const nodes: PmNode[] = [
      { type: "heading", attrs: { level: 2 }, content: [t("Plan")] },
      { type: "paragraph", content: [t("bold", [{ type: "bold" }]), t(" and "), t("code", [{ type: "code" }])] },
      { type: "orderedList", attrs: { start: 3 }, content: [{ type: "listItem", content: [{ type: "paragraph", content: [t("third")] }] }] },
      {
        type: "taskList",
        content: [
          { type: "taskItem", attrs: { checked: true }, content: [{ type: "paragraph", content: [t("done")] }] },
          { type: "taskItem", attrs: { checked: false }, content: [{ type: "paragraph", content: [t("open")] }] },
        ],
      },
      { type: "codeBlock", content: [t("let x = 1")] },
      { type: "blockquote", content: [{ type: "paragraph", content: [t("quoted")] }] },
      { type: "horizontalRule" },
    ]
    const { container, getAllByRole } = render(
      <div className="note-doc">
        <NoteBlocks nodes={nodes} />
      </div>,
    )
    expect(container.querySelector("h2")?.textContent).toBe("Plan")
    expect(container.querySelector("strong")?.textContent).toBe("bold")
    expect(container.querySelector("p code")?.textContent).toBe("code")
    expect(container.querySelector("ol")?.getAttribute("start")).toBe("3")
    expect(getAllByRole("img").map((el) => el.getAttribute("aria-label"))).toEqual(["Done", "Not done"])
    expect(container.querySelector('li[data-checked="true"]')?.textContent).toBe("done")
    expect(container.querySelector("pre code")?.textContent).toBe("let x = 1")
    expect(container.querySelector("blockquote")?.textContent).toBe("quoted")
    expect(container.querySelector("hr")).toBeTruthy()
  })

  it("renders tables with header cells, in a sideways-scrolling wrapper", () => {
    const cell = (type: string, text: string): PmNode => ({ type, content: [{ type: "paragraph", content: text ? [t(text)] : [] }] })
    const nodes: PmNode[] = [
      {
        type: "table",
        content: [
          { type: "tableRow", content: [cell("tableHeader", "Item"), cell("tableHeader", "Cost")] },
          { type: "tableRow", content: [cell("tableCell", "Rent"), cell("tableCell", "")] },
        ],
      },
    ]
    const { container } = render(
      <div className="note-doc">
        <NoteBlocks nodes={nodes} />
      </div>,
    )
    expect(container.querySelector(".note-table > table")).toBeTruthy()
    expect([...container.querySelectorAll("th")].map((c) => c.textContent)).toEqual(["Item", "Cost"])
    expect([...container.querySelectorAll("td")].map((c) => c.textContent)).toEqual(["Rent", ""])
    expect(container.querySelectorAll("tr")).toHaveLength(2)
  })

  it("keeps only safe links", () => {
    const nodes: PmNode[] = [
      {
        type: "paragraph",
        content: [t("site", [{ type: "link", attrs: { href: "https://example.com" } }]), t("bad", [{ type: "link", attrs: { href: "javascript:alert(1)" } }])],
      },
    ]
    const { container } = render(<NoteBlocks nodes={nodes} />)
    const links = container.querySelectorAll("a")
    expect(links).toHaveLength(1)
    expect(links[0]!.getAttribute("href")).toBe("https://example.com")
    expect(container.textContent).toBe("sitebad")
  })
})
