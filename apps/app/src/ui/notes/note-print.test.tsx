import { act, cleanup, render } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import type { PmNode } from "./note-markdown"
import { useNotePrint, type PrintJob } from "./note-print"

const doc: PmNode = {
  type: "doc",
  content: [
    { type: "paragraph", content: [{ type: "text", text: "Board: meeting?" }] },
    { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Agenda" }] },
  ],
}
const job: PrintJob = { title: "Board: meeting?", edited: "Edited Tuesday, 3 November 2026 at 4:00 pm", doc }

let api: ReturnType<typeof useNotePrint> | null = null
function Harness({ onError }: { onError: (m: string) => void }) {
  api = useNotePrint(onError)
  return <>{api.element}</>
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  document.documentElement.dataset.theme = "light"
  document.title = ""
})

describe("useNotePrint", () => {
  it("prints only the note, in the light theme, then puts the page back", async () => {
    document.documentElement.dataset.theme = "dark"
    document.title = "Personal"
    const seen: { theme?: string | undefined; title: string; printing: boolean; text: string }[] = []
    vi.spyOn(window, "print").mockImplementation(() => {
      seen.push({
        theme: document.documentElement.dataset.theme,
        title: document.title,
        printing: document.body.classList.contains("is-printing"),
        text: document.querySelector(".print-root")?.textContent ?? "",
      })
    })
    render(<Harness onError={() => undefined} />)
    await act(() => api!.print(job))
    expect(seen).toEqual([{ theme: "light", title: "Board meeting", printing: true, text: "Board: meeting?Edited Tuesday, 3 November 2026 at 4:00 pmAgenda" }])
    expect(document.querySelector(".print-root h1")?.textContent).toBe("Board: meeting?")
    act(() => {
      window.dispatchEvent(new Event("afterprint"))
    })
    expect(document.documentElement.dataset.theme).toBe("dark")
    expect(document.title).toBe("Personal")
    expect(document.body.classList.contains("is-printing")).toBe(false)
  })

  it("reports a failed print (the desktop shell refusing) and restores the page", async () => {
    document.documentElement.dataset.theme = "dark"
    vi.spyOn(window, "print").mockImplementation(() => Promise.reject(new Error("not allowed")) as unknown as undefined)
    vi.spyOn(console, "error").mockImplementation(() => undefined)
    const onError = vi.fn()
    render(<Harness onError={onError} />)
    await act(() => api!.print(job))
    expect(onError).toHaveBeenCalledWith("Couldn't open printing. If you use the desktop app, update it and try again.")
    expect(document.documentElement.dataset.theme).toBe("dark")
    expect(document.body.classList.contains("is-printing")).toBe(false)
  })
})
