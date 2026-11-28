import { describe, expect, it } from "vitest"
import { registerNativePush } from "./register-native-push"

const fcmToken = "fcm-token:" + "A".repeat(140)

function deps(over: Partial<Parameters<typeof registerNativePush>[0]> = {}) {
  const calls: { url: string; init: RequestInit }[] = []
  const saved: string[] = []
  const d: Parameters<typeof registerNativePush>[0] = {
    platform: "android",
    deviceId: "device_1",
    getToken: async () => fcmToken,
    baseUrl: "http://10.0.2.2:8787",
    cookie: async () => "better-auth.session_token=abc",
    saveToken: async (t) => {
      saved.push(t)
    },
    fetch: (async (url: string, init: RequestInit) => {
      calls.push({ url, init })
      return new Response(null, { status: 204 })
    }) as unknown as typeof fetch,
    ...over,
  }
  return { d, calls, saved }
}

describe("registering the push token", () => {
  it("posts the token with the session cookie and saves it for sign-out", async () => {
    const { d, calls, saved } = deps()
    expect(await registerNativePush(d)).toBe("registered")
    expect(calls[0]?.url).toBe("http://10.0.2.2:8787/api/push/native/register")
    expect(calls[0]?.init.headers).toEqual({ "content-type": "application/json", cookie: "better-auth.session_token=abc" })
    expect(JSON.parse(String(calls[0]?.init.body))).toEqual({ deviceId: "device_1", platform: "android", token: fcmToken })
    expect(saved).toEqual([fcmToken])
  })

  it("is a quiet no-op when the build has no Firebase project or APNs entitlement", async () => {
    const { d, calls, saved } = deps({
      getToken: async () => {
        throw new Error("Default FirebaseApp is not initialized")
      },
    })
    expect(await registerNativePush(d)).toBe("no-token")
    expect(calls).toEqual([])
    expect(saved).toEqual([])
  })

  it("uses a token handed over by the token-change event", async () => {
    const apns = "AB".repeat(32)
    const { d, calls, saved } = deps({ platform: "ios", token: apns, getToken: async () => "unused" })
    expect(await registerNativePush(d)).toBe("registered")
    expect(JSON.parse(String(calls[0]?.init.body)).token).toBe(apns.toLowerCase())
    expect(saved).toEqual([apns.toLowerCase()])
  })

  it("does not save the token when the server refuses or is unreachable", async () => {
    const refused = deps({ fetch: (async () => new Response(null, { status: 401 })) as unknown as typeof fetch })
    expect(await registerNativePush(refused.d)).toBe("failed")
    expect(refused.saved).toEqual([])
    const offline = deps({
      fetch: (async () => {
        throw new TypeError("Network request failed")
      }) as unknown as typeof fetch,
    })
    expect(await registerNativePush(offline.d)).toBe("failed")
    expect(await registerNativePush(deps({ getToken: async () => "bad token!" }).d)).toBe("invalid")
  })
})
