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

  it("lists your own templates after the built-in ones and reports the one picked", () => {
    const onPickOwn = vi.fn()
    render(<TemplatePicker onPick={vi.fn()} own={[{ id: "t1", title: "Standup" }, { id: "t2", title: "Interview" }]} onPickOwn={onPickOwn} />)
    const group = screen.getByRole("group", { name: "Your templates" })
    expect(Array.from(group.querySelectorAll("button")).map((b) => b.textContent)).toEqual(["Standup", "Interview"])
    fireEvent.click(screen.getByRole("button", { name: "Interview" }))
    expect(onPickOwn).toHaveBeenCalledWith("t2")
  })

  it("shows no Your templates group when there are none", () => {
    render(<TemplatePicker onPick={vi.fn()} own={[]} onPickOwn={vi.fn()} />)
    expect(screen.queryByRole("group", { name: "Your templates" })).toBeNull()
  })
})
