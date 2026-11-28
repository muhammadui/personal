import type { Occurrence } from "@personal/client"
import { afterEach, describe, expect, it, vi } from "vitest"
import { showSystemNotification } from "./scheduler"

const occurrence = {
  reminder: { id: "r1", title: "Pay the electricity bill", body: "Use the app", timezone: "Africa/Lagos" },
  fireAt: "2026-12-01T15:00:00.000Z",
  occurrenceId: "occ-1",
} as unknown as Occurrence

afterEach(() => {
  delete (window as { personalDesktop?: unknown }).personalDesktop
})

describe("showSystemNotification in the desktop app", () => {
  it("shows the reminder through the desktop shell, tagged with the alert key", async () => {
    const notify = vi.fn().mockResolvedValue(undefined)
    ;(window as { personalDesktop?: unknown }).personalDesktop = { notify, platform: "macos", version: "0.1.0" }
    expect(await showSystemNotification(occurrence, false, { offsetMin: -10, key: "occ-1@-10" })).toBe(true)
    expect(notify).toHaveBeenCalledTimes(1)
    const sent = notify.mock.calls[0]![0] as { title: string; body: string; tag: string; url: string }
    expect(sent.title).toBe("Pay the electricity bill")
    expect(sent.tag).toBe("occ-1@-10")
    expect(sent.body).toContain("In 10 min")
    expect(sent.body).toContain("Use the app")
  })

  it("reports failure so the in-app alert shows instead", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {})
    ;(window as { personalDesktop?: unknown }).personalDesktop = { notify: vi.fn().mockRejectedValue(new Error("denied")), platform: "macos", version: "0.1.0" }
    expect(await showSystemNotification(occurrence, true)).toBe(false)
  })

  it("does nothing outside the desktop app without notification permission", async () => {
    expect(await showSystemNotification(occurrence, false)).toBe(false)
  })
})
