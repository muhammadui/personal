import { describe, expect, it } from "vitest"
import { PRODUCTION_API_URL, resolveApiUrl } from "./api-url"

describe("resolveApiUrl", () => {
  it("uses production in release builds", () => {
    expect(resolveApiUrl({ dev: false, os: "android" })).toBe(PRODUCTION_API_URL)
    expect(PRODUCTION_API_URL).toBe("https://notes.muhammadbniu.com")
  })

  it("uses the computer's local API in development builds", () => {
    expect(resolveApiUrl({ dev: true, os: "android" })).toBe("http://10.0.2.2:8787")
    expect(resolveApiUrl({ dev: true, os: "ios" })).toBe("http://localhost:8787")
  })

  it("lets EXPO_PUBLIC_API_URL override both, without a trailing slash", () => {
    expect(resolveApiUrl({ envUrl: "http://10.0.2.2:8790/", dev: true, os: "android" })).toBe("http://10.0.2.2:8790")
    expect(resolveApiUrl({ envUrl: "https://staging.example.com", dev: false, os: "ios" })).toBe("https://staging.example.com")
    expect(resolveApiUrl({ envUrl: "  ", dev: false, os: "ios" })).toBe(PRODUCTION_API_URL)
  })
})
