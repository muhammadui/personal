import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { TemplatePicker } from "./template-picker"

afterEach(cleanup)

describe("TemplatePicker", () => {
  it("lists every template as a button and reports the one picked", () => {
    const onPick = vi.fn()
    render(<TemplatePicker onPick={onPick} />)
    const group = screen.getByRole("group", { name: "Start from a template" })
    expect(Array.from(group.querySelectorAll("button")).map((b) => b.textContent)).toEqual(["Blank", "Meeting", "Weekly review", "Journal", "Cornell notes", "Daily planner"])
    fireEvent.click(screen.getByRole("button", { name: "Cornell notes" }))
    expect(onPick).toHaveBeenCalledWith("cornell")
  })
})
