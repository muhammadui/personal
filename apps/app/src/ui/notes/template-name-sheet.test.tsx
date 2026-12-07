import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { TemplateNameSheet } from "./template-name-sheet"

afterEach(cleanup)

const props = { onClose: vi.fn(), title: "Save as template", submitLabel: "Save template", onSubmit: vi.fn() }
const field = () => screen.getByLabelText("Template name") as HTMLInputElement

describe("TemplateNameSheet", () => {
  it("keeps the typed name when the note's title is saved while the sheet is open", () => {
    const { rerender } = render(<TemplateNameSheet {...props} open initial="Daily" />)
    expect(field().value).toBe("Daily")
    fireEvent.change(field(), { target: { value: "Standup" } })
    rerender(<TemplateNameSheet {...props} open initial="Daily notes" />)
    expect(field().value).toBe("Standup")
  })

  it("starts from the current title each time it opens", () => {
    const { rerender } = render(<TemplateNameSheet {...props} open initial="Daily" />)
    fireEvent.change(field(), { target: { value: "Standup" } })
    rerender(<TemplateNameSheet {...props} open={false} initial="Daily" />)
    rerender(<TemplateNameSheet {...props} open initial="Weekly" />)
    expect(field().value).toBe("Weekly")
  })
})
