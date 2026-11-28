import { afterAll, describe, expect, it } from "vitest"
import { cookieFrom, createTestServer, prehash, uniqueEmail } from "./helpers"

const allowed = [uniqueEmail("np0"), uniqueEmail("np1")]
const server = createTestServer({ allowedEmails: allowed })
afterAll(() => server.close())

async function phoneSession(email: string) {
  const res = await server.nativeRequest("/api/auth/sign-up/email", {
    method: "POST",
    body: JSON.stringify({ email, password: prehash("pw"), name: "p" }),
  })
  const body = (await res.json()) as { user: { id: string } }
  return { cookie: cookieFrom(res), userId: body.user.id }
}

const apnsToken = "AB".repeat(32)
const fcmToken = "dGVzdC10b2tlbg:APA91b" + "x".repeat(140)

describe("native push tokens", () => {
  it("registers iPhone and Android tokens for the signed-in user and unregisters them", async () => {
    const { cookie, userId } = await phoneSession(allowed[0]!)
    const register = (body: unknown) => server.nativeRequest("/api/push/native/register", { method: "POST", cookie, body: JSON.stringify(body) })

    expect((await register({ deviceId: "iphone_1", platform: "ios", token: apnsToken })).status).toBe(200)
    expect((await register({ deviceId: "pixel_1", platform: "android", token: fcmToken })).status).toBe(200)
    const mine = server.hub.nativeTokens.filter((t) => t.userId === userId).map((t) => t.input)
    // APNs tokens are stored in lower case so unregister matches however the app spells them.
    expect(mine).toEqual([
      { deviceId: "iphone_1", platform: "ios", token: apnsToken.toLowerCase() },
      { deviceId: "pixel_1", platform: "android", token: fcmToken },
    ])

    const unregister = await server.nativeRequest("/api/push/native/unregister", { method: "POST", cookie, body: JSON.stringify({ token: apnsToken }) })
    expect(unregister.status).toBe(200)
    expect(server.hub.nativeTokens.filter((t) => t.userId === userId).map((t) => t.input.platform)).toEqual(["android"])
  })

  it("rejects malformed tokens and unknown fields", async () => {
    const { cookie } = await phoneSession(allowed[1]!)
    const bad = [
      { deviceId: "iphone_1", platform: "ios", token: "not-hex" },
      { deviceId: "iphone_1", platform: "ios", token: "ab" },
      { deviceId: "pixel_1", platform: "android", token: "short" },
      { deviceId: "pixel_1", platform: "android", token: "has spaces " + "x".repeat(40) },
      { deviceId: "bad device id!", platform: "android", token: fcmToken },
      { deviceId: "pixel_1", platform: "windows", token: fcmToken },
      { deviceId: "pixel_1", platform: "android", token: fcmToken, extra: true },
      null,
    ]
    for (const body of bad) {
      const res = await server.nativeRequest("/api/push/native/register", { method: "POST", cookie, body: JSON.stringify(body) })
      expect(res.status, JSON.stringify(body)).toBe(400)
    }
    const res = await server.nativeRequest("/api/push/native/unregister", { method: "POST", cookie, body: "{}" })
    expect(res.status).toBe(400)
  })

  it("refuses token changes without a session", async () => {
    const body = JSON.stringify({ deviceId: "iphone_1", platform: "ios", token: apnsToken })
    expect((await server.nativeRequest("/api/push/native/register", { method: "POST", body })).status).toBe(401)
    expect((await server.nativeRequest("/api/push/native/unregister", { method: "POST", body: JSON.stringify({ token: apnsToken }) })).status).toBe(401)
  })
})
