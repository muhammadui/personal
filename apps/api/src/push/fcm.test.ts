import type { NativeReminderPush } from "@personal/core"
import { describe, expect, it } from "vitest"
import { FCM_TOKEN_MARGIN_MS, fcmConfigFrom, sendFcm } from "./fcm"
import { MemoryTokenCache } from "./jwt"
import { makeServiceAccount, verifyJwt } from "./test-keys"

const push: NativeReminderPush = {
  type: "reminder",
  reminderId: "0193b1c2-0000-7000-8000-000000000001",
  occurrenceId: "5f1d7c2e-1111-5222-8333-444455556666",
  alertKey: "5f1d7c2e-1111-5222-8333-444455556666",
  title: "Pay bill",
  body: "Reminder · 4:00 pm\nAccount 1234",
  url: "/reminders/5f1d7c2e-1111-5222-8333-444455556666",
}
const tokenA = "fcm-token-a:" + "A".repeat(140)
const tokenB = "fcm-token-b:" + "B".repeat(140)
const now = Date.parse("2026-11-28T10:00:00.000Z")
const TOKEN_URL = "https://oauth2.googleapis.com/token"
const SEND_URL = "https://fcm.googleapis.com/v1/projects/personal-test/messages:send"

type Call = { url: string; headers: Headers; body: string }

function fakeGoogle(send: (body: { message: { token: string } }, n: number) => Response) {
  const calls: Call[] = []
  let tokens = 0
  let sends = 0
  const fetchImpl = (async (url: string, init: RequestInit) => {
    calls.push({ url, headers: new Headers(init.headers), body: String(init.body) })
    if (url === TOKEN_URL) return Response.json({ access_token: `access-${++tokens}`, expires_in: 3599, token_type: "Bearer" })
    return send(JSON.parse(String(init.body)) as { message: { token: string } }, ++sends)
  }) as unknown as typeof fetch
  return { calls, fetchImpl, tokenCalls: () => calls.filter((c) => c.url === TOKEN_URL), sendCalls: () => calls.filter((c) => c.url === SEND_URL) }
}

describe("FCM sender", () => {
  it("is not configured without a readable service account", () => {
    expect(fcmConfigFrom(undefined)).toBeNull()
    expect(fcmConfigFrom("not json")).toBeNull()
    expect(fcmConfigFrom(JSON.stringify({ project_id: "p" }))).toBeNull()
  })

  it("gets an access token with an RS256 service-account JWT, then sends a data message", async () => {
    const { json, publicKey } = await makeServiceAccount()
    const cfg = fcmConfigFrom(json)!
    const google = fakeGoogle(() => Response.json({ name: "projects/personal-test/messages/1" }))
    const result = await sendFcm([tokenA], push, cfg, { cache: new MemoryTokenCache(), fetch: google.fetchImpl, now })
    expect(result).toEqual({ sent: 1, failed: 0, gone: [] })

    const tokenCall = google.tokenCalls()[0]!
    const form = new URLSearchParams(tokenCall.body)
    expect(tokenCall.headers.get("content-type")).toBe("application/x-www-form-urlencoded")
    expect(form.get("grant_type")).toBe("urn:ietf:params:oauth:grant-type:jwt-bearer")
    const decoded = await verifyJwt(form.get("assertion")!, publicKey)
    expect(decoded.valid).toBe(true)
    expect(decoded.header).toEqual({ alg: "RS256", typ: "JWT", kid: "key123" })
    expect(decoded.claims).toEqual({
      iss: "push@personal-test.iam.gserviceaccount.com",
      scope: "https://www.googleapis.com/auth/firebase.messaging",
      aud: TOKEN_URL,
      iat: now / 1000,
      exp: now / 1000 + 3600,
    })

    const send = google.sendCalls()[0]!
    expect(send.headers.get("authorization")).toBe("Bearer access-1")
    expect(JSON.parse(send.body)).toEqual({
      message: {
        token: tokenA,
        data: {
          type: "reminder",
          reminderId: push.reminderId,
          occurrenceId: push.occurrenceId,
          alertKey: push.alertKey,
          title: "Pay bill",
          body: "Reminder · 4:00 pm\nAccount 1234",
          url: push.url,
          message: "Reminder · 4:00 pm\nAccount 1234",
          categoryId: "reminder",
          channelId: "reminders",
          tag: push.alertKey,
        },
        android: { priority: "HIGH", ttl: "86400s", collapse_key: push.alertKey },
      },
    })
    // FCM data values must all be strings.
    for (const v of Object.values((JSON.parse(send.body) as { message: { data: Record<string, unknown> } }).message.data)) expect(typeof v).toBe("string")
  })

  it("keeps the access token until shortly before it expires", async () => {
    const { json } = await makeServiceAccount()
    const cfg = fcmConfigFrom(json)!
    const cache = new MemoryTokenCache()
    const google = fakeGoogle(() => Response.json({ name: "m" }))
    await sendFcm([tokenA], push, cfg, { cache, fetch: google.fetchImpl, now })
    await sendFcm([tokenA, tokenB], push, cfg, { cache, fetch: google.fetchImpl, now: now + 50 * 60_000 })
    expect(google.tokenCalls()).toHaveLength(1)
    await sendFcm([tokenA], push, cfg, { cache, fetch: google.fetchImpl, now: now + 3599_000 - FCM_TOKEN_MARGIN_MS })
    expect(google.tokenCalls()).toHaveLength(2)
    expect(google.sendCalls().at(-1)!.headers.get("authorization")).toBe("Bearer access-2")
  })

  it("prunes tokens FCM reports as unregistered, and keeps the rest", async () => {
    const { json } = await makeServiceAccount()
    const cfg = fcmConfigFrom(json)!
    const unregistered = {
      error: { code: 404, status: "NOT_FOUND", details: [{ "@type": "type.googleapis.com/google.firebase.fcm.v1.FcmError", errorCode: "UNREGISTERED" }] },
    }
    const google = fakeGoogle((body) => {
      if (body.message.token === tokenA) return Response.json(unregistered, { status: 404 })
      return Response.json({ error: { code: 503, status: "UNAVAILABLE" } }, { status: 503 })
    })
    const result = await sendFcm([tokenA, tokenB], push, cfg, { cache: new MemoryTokenCache(), fetch: google.fetchImpl, now })
    expect(result).toEqual({ sent: 0, failed: 1, gone: [tokenA] })
  })

  it("gets a new access token and retries once when FCM refuses the old one", async () => {
    const { json } = await makeServiceAccount()
    const cfg = fcmConfigFrom(json)!
    const google = fakeGoogle((_b, n) => (n === 1 ? Response.json({ error: { code: 401, status: "UNAUTHENTICATED" } }, { status: 401 }) : Response.json({ name: "m" })))
    const result = await sendFcm([tokenA], push, cfg, { cache: new MemoryTokenCache(), fetch: google.fetchImpl, now })
    expect(result).toEqual({ sent: 1, failed: 0, gone: [] })
    expect(google.sendCalls().map((c) => c.headers.get("authorization"))).toEqual(["Bearer access-1", "Bearer access-2"])
  })

  it("never throws when Google is unreachable", async () => {
    const { json } = await makeServiceAccount()
    const failing = (async () => {
      throw new TypeError("network down")
    }) as unknown as typeof fetch
    const result = await sendFcm([tokenA], push, fcmConfigFrom(json)!, { cache: new MemoryTokenCache(), fetch: failing, now })
    expect(result).toEqual({ sent: 0, failed: 1, gone: [] })
  })
})
