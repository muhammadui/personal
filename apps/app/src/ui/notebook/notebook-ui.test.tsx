import { HIGHLIGHTER_COLOURS, PEN_COLOURS } from "@personal/client"
import { act, fireEvent, render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import { hexChannels, lightToken } from "./ink-colours"
import { pdfFileName } from "./notebook-pdf"
import { PageStrip } from "./page-strip"
import { DEFAULT_PEN, setPenState } from "./pen-settings"
import { PenToolbar } from "./pen-toolbar"

const page = (id: string, rank: string, bookmarked = false) =>
  ({ id, note_id: "n", rank, paper: "lined", bookmarked, width_pt: 595.28, height_pt: 841.89, created_at: "", updated_at: "" }) as never

describe("pen toolbar", () => {
  it("shows the pen colours, switches tools, and the eraser's part/whole choice", () => {
    const changes: unknown[] = []
    const { rerender } = render(<PenToolbar pen={DEFAULT_PEN} onChange={(c) => changes.push(c)} />)
    expect(screen.getAllByRole("radio", { name: /Ink|Blue|Orange|Green|Red/ })).toHaveLength(PEN_COLOURS.length)
    fireEvent.click(screen.getByRole("radio", { name: "Blue" }))
    fireEvent.click(screen.getByRole("radio", { name: "Thick" }))
    fireEvent.click(screen.getByRole("button", { name: "Highlighter" }))
    expect(changes).toEqual([{ penColour: "ink-blue" }, { penThickness: 3 }, { tool: "highlighter" }])

    rerender(<PenToolbar pen={{ ...DEFAULT_PEN, tool: "highlighter" }} onChange={(c) => changes.push(c)} />)
    expect(screen.getAllByRole("radio", { name: /Orange|Green|Blue|Pink/ })).toHaveLength(HIGHLIGHTER_COLOURS.length)
    expect(screen.getByRole("button", { name: "Highlighter" }).getAttribute("aria-pressed")).toBe("true")

    rerender(<PenToolbar pen={{ ...DEFAULT_PEN, tool: "eraser" }} onChange={(c) => changes.push(c)} />)
    expect(screen.queryByRole("radio", { name: "Blue" })).toBeNull()
    fireEvent.click(screen.getByRole("radio", { name: "Erase whole strokes" }))
    fireEvent.click(screen.getByRole("radio", { name: "Thin" }))
    expect(changes.slice(-2)).toEqual([{ eraserMode: "stroke" }, { eraserThickness: 1 }])
  })

  it("remembers pen settings on this device", () => {
    act(() => setPenState({ sensitivity: "high", penColour: "ink-red" }))
    expect(JSON.parse(localStorage.getItem("personal.pen") ?? "{}")).toMatchObject({ sensitivity: "high", penColour: "ink-red" })
  })
})

describe("page strip", () => {
  it("lists pages in order with numbers and bookmarks, filters bookmarks, and adds pages", () => {
    const picked: string[] = []
    let added = 0
    const pages = [page("a", "1"), page("b", "2", true), page("c", "3")]
    const { rerender } = render(<PageStrip pages={pages} currentId="b" thumbs={new Map()} bookmarkedOnly={false} onSelect={(id) => picked.push(id)} onAdd={() => added++} onMove={() => {}} />)
    expect(screen.getAllByRole("button", { name: /^Page/ }).map((b) => b.getAttribute("aria-label"))).toEqual(["Page 1", "Page 2, bookmarked", "Page 3"])
    expect(screen.getByRole("button", { name: "Page 2, bookmarked" }).getAttribute("aria-current")).toBe("page")
    fireEvent.click(screen.getByRole("button", { name: "Page 3" }))
    fireEvent.click(screen.getByRole("button", { name: "Add page" }))
    expect(picked).toEqual(["c"])
    expect(added).toBe(1)

    rerender(<PageStrip pages={pages} currentId="b" thumbs={new Map()} bookmarkedOnly onSelect={() => {}} onAdd={() => {}} onMove={() => {}} />)
    expect(screen.getAllByRole("button", { name: /^Page/ })).toHaveLength(1)
    expect(screen.queryByRole("button", { name: "Add page" })).toBeNull()
  })
})

describe("colours and files", () => {
  it("reads token light values for PDF export, never hard-coded hex", () => {
    expect(lightToken("ink")).toMatch(/^#[0-9A-F]{6}$/i)
    expect(hexChannels("#FF0080")).toEqual([1, 0, 128 / 255])
    expect(pdfFileName('Bio: "week 1"')).toBe("Bio week 1.pdf")
    expect(pdfFileName("")).toBe("Notebook.pdf")
  })
})
