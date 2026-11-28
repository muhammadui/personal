import { describe, expect, it } from "vitest"
import { staticEnvironment } from "@personal/client"
import { phoneEngineOptions } from "./phone-engine-options"

describe("phone sync engine options", () => {
  it("sends the stored session cookie on API calls and the socket, with cookie mode off", async () => {
    let stored = "better-auth.session_token=abc; better-auth.session_data=xyz"
    const sockets: { url: string; headers: Record<string, string> }[] = []
    const { options, prime } = phoneEngineOptions({
      baseUrl: "http://10.0.2.2:8787",
      cookie: async () => stored,
      environment: staticEnvironment,
      openSocket: (url, headers) => {
        sockets.push({ url, headers })
        return null
      },
    })
    expect(options.baseUrl).toBe("http://10.0.2.2:8787")
    expect(options.credentials).toBe("omit")
    expect(options.environment).toBe(staticEnvironment)

    await prime()
    options.openSocket?.("ws://10.0.2.2:8787/api/ws?deviceId=d")
    expect(sockets[0]).toEqual({ url: "ws://10.0.2.2:8787/api/ws?deviceId=d", headers: { cookie: stored } })

    stored = "better-auth.session_token=new"
    expect(await options.headers?.()).toEqual({ cookie: "better-auth.session_token=new" })
    // The socket uses the cookie read by the latest API call.
    options.openSocket?.("ws://x/api/ws")
    expect(sockets[1]?.headers).toEqual({ cookie: "better-auth.session_token=new" })
  })

  it("sends no cookie header when signed out", async () => {
    const { options, prime } = phoneEngineOptions({
      baseUrl: "https://notes.example.com",
      cookie: async () => "",
      environment: staticEnvironment,
      openSocket: () => null,
    })
    await prime()
    expect(await options.headers?.()).toEqual({})
  })
})
