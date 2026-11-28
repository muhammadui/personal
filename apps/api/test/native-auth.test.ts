import { afterAll, describe, expect, it } from "vitest"
import { cookieFrom, createTestServer, prehash, uniqueEmail } from "./helpers"

/**
 * The phone app signs in with Better Auth's Expo client: it has no cookie jar, so it stores the
 * Set-Cookie values in secure storage and sends them back in the Cookie header, with its app
 * scheme in `expo-origin` instead of a browser Origin (docs/auth.md "Native apps").
 */
const allowed = Array.from({ length: 8 }, (_, i) => uniqueEmail(`n${i}`))
const server = createTestServer({ allowedEmails: allowed })
afterAll(() => server.close())

async function nativeSignUp(email: string, password = "phone password") {
  const res = await server.nativeRequest("/api/auth/sign-up/email", {
    method: "POST",
    body: JSON.stringify({ email, password: prehash(password), name: "phone" }),
  })
  return { res, cookie: cookieFrom(res) }
}

async function nativeSignIn(email: string, password = "phone password", expoOrigin?: string | null) {
  const res = await server.nativeRequest("/api/auth/sign-in/email", {
    method: "POST",
    expoOrigin,
    body: JSON.stringify({ email, password: prehash(password) }),
  })
  return { res, cookie: cookieFrom(res) }
}

const withoutCache = (cookie: string) => cookie.replace(/better-auth\.session_data=[^;]+;?\s*/, "")

describe("native sign-in", () => {
  it("signs up an allowlisted email and syncs with the stored cookies", async () => {
    const { res, cookie } = await nativeSignUp(allowed[0]!)
    expect(res.status).toBe(200)
    expect(cookie).toContain("better-auth.session_token=")
    expect(cookie).toContain("better-auth.session_data=")
    const pull = await server.nativeRequest("/api/sync/pull?since=0", { cookie })
    expect(pull.status).toBe(200)
    const body = (await pull.json()) as { changes: { table: string }[] }
    expect(body.changes.map((c) => c.table).sort()).toEqual(["lists", "settings"])
  })

  it("refuses sign-up for an email that is not on the allowlist", async () => {
    const { res } = await nativeSignUp(uniqueEmail("stranger"))
    expect(res.status).toBe(403)
    expect(((await res.json()) as { message: string }).message).toBe("Sign-up is closed on this server.")
  })

  it("signs in with the right password, refuses the wrong one, and the session works for sync", async () => {
    const email = allowed[1]!
    await nativeSignUp(email, "right one")
    expect((await nativeSignIn(email, "wrong one")).res.status).toBe(401)
    const { res, cookie } = await nativeSignIn(email, "right one")
    expect(res.status).toBe(200)
    // Cookie cache shortcut (no Better Auth, no database) and the full session check both work.
    expect((await server.nativeRequest("/api/sync/pull?since=0", { cookie })).status).toBe(200)
    expect((await server.nativeRequest("/api/sync/pull?since=0", { cookie: withoutCache(cookie) })).status).toBe(200)
    const push = await server.nativeRequest("/api/sync/push", {
      method: "POST",
      cookie,
      body: JSON.stringify({ deviceId: "phone_1", mutations: [], docUpdates: [] }),
    })
    expect(push.status).toBe(200)
  })

  it("refuses sync without a valid session", async () => {
    expect((await server.nativeRequest("/api/sync/pull?since=0")).status).toBe(401)
    expect((await server.nativeRequest("/api/sync/pull?since=0", { cookie: "better-auth.session_token=made.up" })).status).toBe(401)
    expect((await server.nativeRequest("/api/sync/push", { method: "POST", body: "{}" })).status).toBe(401)

    const email = allowed[2]!
    const { cookie } = await nativeSignUp(email)
    const signOut = await server.nativeRequest("/api/auth/sign-out", { method: "POST", cookie, body: "{}" })
    expect(signOut.status).toBe(200)
    expect((await server.nativeRequest("/api/sync/pull?since=0", { cookie: withoutCache(cookie) })).status).toBe(401)
  })

  it("verifies the email with a code from the phone", async () => {
    const email = allowed[3]!
    const { cookie } = await nativeSignUp(email)
    const otp = server.emails.filter((m) => m.to === email).pop()!.subject.slice(0, 6)
    const res = await server.nativeRequest("/api/auth/email-otp/verify-email", {
      method: "POST",
      cookie,
      body: JSON.stringify({ email, otp }),
    })
    expect(res.status).toBe(200)
    const rows = await server.db.sql<{ email_verified: boolean }[]>`SELECT email_verified FROM "user" WHERE email = ${email}`
    expect(rows[0]?.email_verified).toBe(true)
  })

  it("refuses a signed-in request from an app origin that is not ours, or with no origin at all", async () => {
    const email = allowed[4]!
    const { cookie } = await nativeSignUp(email)
    // Better Auth checks the origin of requests that carry cookies (cross-site request forgery).
    const evil = await server.nativeRequest("/api/auth/sign-out", { method: "POST", cookie, expoOrigin: "evil://", body: "{}" })
    expect(evil.status).toBe(403)
    expect((await nativeSignIn(email, "phone password", "evil://")).res.status).toBe(403)
    expect((await nativeSignIn(email, "phone password", "exp://")).res.status).toBe(403)
    const noOrigin = await server.nativeRequest("/api/auth/sign-out", { method: "POST", cookie, expoOrigin: null, body: "{}" })
    expect(noOrigin.status).toBe(403)
  })

  it("does not expose the Expo social sign-in redirect", async () => {
    const res = await server.nativeRequest("/api/auth/expo-authorization-proxy?authorizationURL=" + encodeURIComponent("https://example.com/?state=x"))
    expect(res.status).toBe(404)
  })
})

describe("native sign-in rate limits", () => {
  const limited = createTestServer({ allowedEmails: [allowed[5]!], rateLimit: true })
  afterAll(() => limited.close())

  it("limits sign-in attempts from a phone like the web (5 per 15 minutes)", async () => {
    const email = allowed[5]!
    const headers = { "cf-connecting-ip": "203.0.113.9" }
    expect(
      (
        await limited.nativeRequest("/api/auth/sign-up/email", {
          method: "POST",
          headers,
          body: JSON.stringify({ email, password: prehash("pw"), name: "p" }),
        })
      ).status,
    ).toBe(200)
    const statuses: number[] = []
    for (let i = 0; i < 6; i++) {
      const res = await limited.nativeRequest("/api/auth/sign-in/email", {
        method: "POST",
        headers,
        body: JSON.stringify({ email, password: prehash("wrong") }),
      })
      statuses.push(res.status)
    }
    expect(statuses.slice(0, 5).every((s) => s === 401)).toBe(true)
    expect(statuses[5]).toBe(429)
  })
})
