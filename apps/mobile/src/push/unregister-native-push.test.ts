import { nativePushUnregisterSchema } from "@personal/core"
import { describe, expect, it, vi } from "vitest"
import { unregisterNativePush } from "./unregister-native-push"

describe("unregisterNativePush", () => {
  it("does nothing without a token", async () => {
    const fetch = vi.fn()
    expect(await unregisterNativePush({ token: null, baseUrl: "http://x", cookie: "c=1", fetch })).toBe("skipped")
    expect(fetch).not.toHaveBeenCalled()
  })

  it("posts the token with the session cookie, in the shape the server validates", async () => {
    const fetch = vi.fn(async () => new Response(JSON.stringify({ ok: true })))
    expect(await unregisterNativePush({ token: "fcm-token", baseUrl: "http://10.0.2.2:8787", cookie: "c=1", fetch })).toBe("done")
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe("http://10.0.2.2:8787/api/push/native/unregister")
    expect(init.method).toBe("POST")
    expect((init.headers as Record<string, string>).cookie).toBe("c=1")
    expect(nativePushUnregisterSchema.safeParse(JSON.parse(String(init.body))).success).toBe(true)
  })

  it("never throws, so sign-out continues offline", async () => {
    const fetch = vi.fn(async () => {
      throw new TypeError("Network request failed")
    })
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined)
    expect(await unregisterNativePush({ token: "t", baseUrl: "http://x", cookie: "", fetch })).toBe("failed")
    warn.mockRestore()
  })
})
