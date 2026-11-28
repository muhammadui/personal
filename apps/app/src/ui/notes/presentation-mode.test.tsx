import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import type { PmNode } from "./note-markdown"
import { PresentationMode } from "./presentation-mode"

afterEach(cleanup)

const t = (text: string): PmNode => ({ type: "text", text })
const doc: PmNode = {
  type: "doc",
  content: [
    { type: "paragraph", content: [t("Launch plan")] },
    { type: "paragraph", content: [t("Why now")] },
    { type: "heading", attrs: { level: 2 }, content: [t("Goals")] },
    { type: "bulletList", content: [{ type: "listItem", content: [{ type: "paragraph", content: [t("Ship it")] }] }] },
    { type: "heading", attrs: { level: 2 }, content: [t("Risks")] },
    { type: "paragraph", content: [t("Time")] },
  ],
}

// jsdom has no modal dialogs, so the dialog's content counts as hidden: query with hidden: true.
const slide = () => screen.getByRole("region", { hidden: true })
const button = (name: string) => screen.getByRole("button", { name, hidden: true })
const key = (k: string) => fireEvent.keyDown(document, { key: k })

describe("PresentationMode", () => {
  it("shows one section per slide and moves with keys and buttons", () => {
    render(<PresentationMode open onClose={() => undefined} doc={doc} />)
    expect(slide().getAttribute("aria-label")).toBe("Slide 1 of 3")
    expect(slide().textContent).toBe("Launch planWhy now")
    expect(button("Previous slide")).toHaveProperty("disabled", true)

    key("ArrowRight")
    expect(slide().getAttribute("aria-label")).toBe("Slide 2 of 3")
    expect(slide().querySelector("h2")?.textContent).toBe("Goals")

    fireEvent.click(button("Next slide"))
    expect(slide().textContent).toBe("RisksTime")
    expect(button("Next slide")).toHaveProperty("disabled", true)

    key("ArrowRight") // stays on the last slide
    expect(slide().getAttribute("aria-label")).toBe("Slide 3 of 3")
    key("Home")
    expect(slide().getAttribute("aria-label")).toBe("Slide 1 of 3")
    key("End")
    expect(slide().getAttribute("aria-label")).toBe("Slide 3 of 3")
    key("PageUp")
    expect(slide().getAttribute("aria-label")).toBe("Slide 2 of 3")
  })

  it("moves with a sideways swipe and ignores a scroll", () => {
    const { container } = render(<PresentationMode open onClose={() => undefined} doc={doc} />)
    const stage = container.ownerDocument.querySelector(".present")!
    const swipe = (fromX: number, toX: number, dy = 0) => {
      fireEvent.touchStart(stage, { touches: [{ clientX: fromX, clientY: 300 }] })
      fireEvent.touchEnd(stage, { changedTouches: [{ clientX: toX, clientY: 300 + dy }] })
    }
    swipe(300, 100)
    expect(slide().getAttribute("aria-label")).toBe("Slide 2 of 3")
    swipe(300, 240, 200) // mostly vertical: a scroll, not a swipe
    expect(slide().getAttribute("aria-label")).toBe("Slide 2 of 3")
    swipe(100, 300)
    expect(slide().getAttribute("aria-label")).toBe("Slide 1 of 3")
  })

  it("closes with the close button and with Esc", () => {
    const onClose = vi.fn()
    render(<PresentationMode open onClose={onClose} doc={doc} />)
    fireEvent.click(button("Close presentation"))
    fireEvent(screen.getByLabelText("Presentation"), new Event("cancel", { cancelable: true }))
    expect(onClose).toHaveBeenCalledTimes(2)
  })

  it("has a single slide and no navigation for a note without headings", () => {
    render(<PresentationMode open onClose={() => undefined} doc={{ type: "doc", content: [{ type: "paragraph", content: [t("Just this")] }] }} />)
    expect(slide().getAttribute("aria-label")).toBe("Slide 1 of 1")
    expect(screen.queryByRole("button", { name: "Next slide", hidden: true })).toBeNull()
  })

  it("shows a table on its slide", () => {
    const cell = (text: string): PmNode => ({ type: "tableCell", content: [{ type: "paragraph", content: [t(text)] }] })
    const withTable: PmNode = { type: "doc", content: [{ type: "paragraph", content: [t("Budget")] }, { type: "table", content: [{ type: "tableRow", content: [cell("Rent"), cell("40")] }] }] }
    render(<PresentationMode open onClose={() => undefined} doc={withTable} />)
    expect([...slide().querySelectorAll("td")].map((c) => c.textContent)).toEqual(["Rent", "40"])
  })
})
