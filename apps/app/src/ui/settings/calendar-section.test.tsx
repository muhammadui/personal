import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { ToastProvider } from "../shell/toast-provider"
import { CalendarSection } from "./calendar-section"

const URL_1 = "https://notes.example.com/api/calendar/AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA.ics"
const URL_2 = "https://notes.example.com/api/calendar/BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB.ics"

type Call = { method: string; path: string }

function fakeServer(initial: { exists: boolean; createdAt: string | null }) {
  const calls: Call[] = []
  let state = initial
  const urls = [URL_1, URL_2]
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } })
  const fetcher = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const method = init?.method ?? "GET"
    calls.push({ method, path: String(input) })
    if (method === "GET") return json(state)
    if (method === "POST") {
      state = { exists: true, createdAt: "2026-11-28T10:00:00.000Z" }
      return json({ url: urls.shift(), createdAt: state.createdAt })
    }
    state = { exists: false, createdAt: null }
    return json({ ok: true })
  })
  return { calls, fetcher }
}

const now = new Date("2026-11-28T12:00:00.000Z")
const renderSection = () =>
  render(
    <ToastProvider>
      <CalendarSection now={now} timeZone="Africa/Lagos" />
    </ToastProvider>,
  )

describe("CalendarSection", () => {
  beforeEach(() => vi.unstubAllGlobals())
  afterEach(cleanup)

  it("creates a link, shows it once with the Google Calendar steps, and copies it", async () => {
    const server = fakeServer({ exists: false, createdAt: null })
    vi.stubGlobal("fetch", server.fetcher)
    const writeText = vi.fn(async () => {})
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true })
    renderSection()

    fireEvent.click(await screen.findByRole("button", { name: "Create link" }))
    const input = (await screen.findByLabelText("Your calendar link")) as HTMLInputElement
    expect(input.value).toBe(URL_1)
    expect(input.readOnly).toBe(true)
    expect(screen.getByText("Next to Other calendars, select + and then From URL.")).toBeTruthy()
    expect(screen.getByText(/Google refreshes subscribed calendars every few hours/)).toBeTruthy()
    expect(screen.getByText("On. Made Sat 28 Nov.")).toBeTruthy()

    fireEvent.click(screen.getByRole("button", { name: "Copy" }))
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(URL_1))
    expect(await screen.findByText("Link copied")).toBeTruthy()
    expect(server.calls.map((c) => `${c.method} ${c.path}`)).toEqual(["GET /api/calendar/link", "POST /api/calendar/link"])
  })

  it("asks before replacing, then shows the new link", async () => {
    const server = fakeServer({ exists: true, createdAt: "2026-11-02T10:00:00.000Z" })
    vi.stubGlobal("fetch", server.fetcher)
    renderSection()

    expect(await screen.findByText("On. Made Mon 2 Nov.")).toBeTruthy()
    // An existing link cannot be shown again: the server keeps only a hash.
    expect(screen.queryByLabelText("Your calendar link")).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: "Replace link" }))
    expect(screen.getByText("Replace the link?")).toBeTruthy()
    expect(server.calls).toHaveLength(1)
    fireEvent.click(screen.getByRole("button", { name: "Replace link" }))
    const input = (await screen.findByLabelText("Your calendar link")) as HTMLInputElement
    expect(input.value).toBe(URL_1)
  })

  it("asks before turning the link off", async () => {
    const server = fakeServer({ exists: true, createdAt: "2026-11-02T10:00:00.000Z" })
    vi.stubGlobal("fetch", server.fetcher)
    renderSection()

    fireEvent.click(await screen.findByRole("button", { name: "Turn off" }))
    expect(screen.getByText("Turn off the link?")).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: "Turn off" }))
    expect(await screen.findByText("Off.")).toBeTruthy()
    expect(screen.getByRole("button", { name: "Create link" })).toBeTruthy()
    expect(server.calls.map((c) => c.method)).toEqual(["GET", "DELETE"])
  })

  it("explains when the server cannot be reached", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new TypeError("Failed to fetch"))))
    vi.spyOn(console, "error").mockImplementation(() => {})
    renderSection()
    expect(await screen.findByText("Not available right now.")).toBeTruthy()
    expect(screen.queryByRole("button", { name: "Create link" })).toBeNull()
  })
})
