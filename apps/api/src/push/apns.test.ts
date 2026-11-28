import type { NativeReminderPush } from "@personal/core"
import { describe, expect, it } from "vitest"
import { apnsConfigFrom, APNS_JWT_TTL_MS, sendApns, type ApnsConfig } from "./apns"
import { MemoryTokenCache } from "./jwt"
import { makeP8, verifyJwt } from "./test-keys"

const push: NativeReminderPush = {
  type: "reminder",
  reminderId: "0193b1c2-0000-7000-8000-000000000001",
  occurrenceId: "5f1d7c2e-1111-5222-8333-444455556666",
  alertKey: "5f1d7c2e-1111-5222-8333-444455556666@-1440",
  title: "Pay bill",
  body: "In 24 hours · 4:00 pm",
  url: "/reminders/5f1d7c2e-1111-5222-8333-444455556666",
}
const tokenA = "a".repeat(64)
const tokenB = "b".repeat(64)
const now = Date.parse("2026-11-28T10:00:00.000Z")

type Call = { url: string; headers: Headers; body: string }

function fakeApns(respond: (url: string, call: number) => Response) {
  const calls: Call[] = []
  const fetchImpl = (async (url: string, init: RequestInit) => {
    calls.push({ url, headers: new Headers(init.headers), body: String(init.body) })
    return respond(url, calls.length)
  }) as unknown as typeof fetch
  return { calls, fetchImpl }
}

async function config(env: ApnsConfig["env"] = "production") {
  const { pem, publicKey } = await makeP8()
  const cfg = apnsConfigFrom({ APNS_KEY_ID: "KEY1234567", APNS_TEAM_ID: "TEAM123456", APNS_PRIVATE_KEY_P8: pem, APNS_BUNDLE_ID: "com.muhammadbniu.personal", APNS_ENV: env })!
  return { cfg, publicKey }
}

describe("APNs sender", () => {
  it("is not configured unless every secret is set", () => {
    expect(apnsConfigFrom({})).toBeNull()
    expect(apnsConfigFrom({ APNS_KEY_ID: "k", APNS_TEAM_ID: "t", APNS_BUNDLE_ID: "b" })).toBeNull()
    expect(apnsConfigFrom({ APNS_KEY_ID: "k", APNS_TEAM_ID: "t", APNS_BUNDLE_ID: "b", APNS_PRIVATE_KEY_P8: "x" })?.env).toBe("production")
  })

  it("sends an ES256-signed alert with the alert key as collapse id and the reminder category", async () => {
    const { cfg, publicKey } = await config("sandbox")
    const { calls, fetchImpl } = fakeApns(() => new Response(null, { status: 200 }))
    const result = await sendApns([tokenA], push, cfg, { cache: new MemoryTokenCache(), fetch: fetchImpl, now })
    expect(result).toEqual({ sent: 1, failed: 0, gone: [] })

    const call = calls[0]!
    expect(call.url).toBe(`https://api.sandbox.push.apple.com/3/device/${tokenA}`)
    expect(call.headers.get("apns-topic")).toBe("com.muhammadbniu.personal")
    expect(call.headers.get("apns-push-type")).toBe("alert")
    expect(call.headers.get("apns-priority")).toBe("10")
    expect(call.headers.get("apns-collapse-id")).toBe(push.alertKey)
    expect(new TextEncoder().encode(call.headers.get("apns-collapse-id")!).length).toBeLessThanOrEqual(64)
    expect(call.headers.get("apns-expiration")).toBe(String(now / 1000 + 24 * 3600))

    const jwt = call.headers.get("authorization")!.replace(/^bearer /, "")
    const decoded = await verifyJwt(jwt, publicKey)
    expect(decoded.valid).toBe(true)
    expect(decoded.header).toEqual({ alg: "ES256", kid: "KEY1234567" })
    expect(decoded.claims).toEqual({ iss: "TEAM123456", iat: now / 1000 })

    expect(JSON.parse(call.body)).toEqual({
      aps: {
        alert: { title: "Pay bill", body: "In 24 hours · 4:00 pm" },
        sound: "default",
        category: "reminder",
        "thread-id": push.occurrenceId,
      },
      type: "reminder",
      reminderId: push.reminderId,
      occurrenceId: push.occurrenceId,
      alertKey: push.alertKey,
      url: push.url,
    })
  })

  it("uses the production host by default", async () => {
    const { cfg } = await config("production")
    const { calls, fetchImpl } = fakeApns(() => new Response(null, { status: 200 }))
    await sendApns([tokenA], push, cfg, { cache: new MemoryTokenCache(), fetch: fetchImpl, now })
    expect(calls[0]!.url.startsWith("https://api.push.apple.com/3/device/")).toBe(true)
  })

  it("reuses the provider token for about 50 minutes, then signs a new one", async () => {
    const { cfg } = await config()
    const cache = new MemoryTokenCache()
    const { calls, fetchImpl } = fakeApns(() => new Response(null, { status: 200 }))
    await sendApns([tokenA], push, cfg, { cache, fetch: fetchImpl, now })
    await sendApns([tokenA], push, cfg, { cache, fetch: fetchImpl, now: now + 49 * 60_000 })
    await sendApns([tokenA], push, cfg, { cache, fetch: fetchImpl, now: now + APNS_JWT_TTL_MS + 1 })
    const auth = calls.map((c) => c.headers.get("authorization"))
    expect(auth[0]).toBe(auth[1])
    expect(auth[2]).not.toBe(auth[0])
  })

  it("prunes tokens Apple reports as gone, and keeps the rest", async () => {
    const { cfg } = await config()
    const tokenC = "c".repeat(64)
    const tokenD = "d".repeat(64)
    const { fetchImpl } = fakeApns((url) => {
      if (url.endsWith(tokenA)) return Response.json({ reason: "Unregistered", timestamp: now }, { status: 410 })
      if (url.endsWith(tokenB)) return Response.json({ reason: "BadDeviceToken" }, { status: 400 })
      if (url.endsWith(tokenC)) return Response.json({ reason: "PayloadTooLarge" }, { status: 413 })
      return Response.json({ reason: "InternalServerError" }, { status: 500 })
    })
    const result = await sendApns([tokenA, tokenB, tokenC, tokenD], push, cfg, { cache: new MemoryTokenCache(), fetch: fetchImpl, now })
    expect(result.gone.sort()).toEqual([tokenA, tokenB])
    expect(result.failed).toBe(2)
  })

  it("signs a new provider token and retries once when Apple says it expired", async () => {
    const { cfg } = await config()
    const cache = new MemoryTokenCache()
    cache.set(`apns-jwt:${cfg.teamId}:${cfg.keyId}`, "stale.jwt.value", now + 60_000)
    const { calls, fetchImpl } = fakeApns((_url, n) => (n === 1 ? Response.json({ reason: "ExpiredProviderToken" }, { status: 403 }) : new Response(null, { status: 200 })))
    const result = await sendApns([tokenA], push, cfg, { cache, fetch: fetchImpl, now })
    expect(result).toEqual({ sent: 1, failed: 0, gone: [] })
    expect(calls[0]!.headers.get("authorization")).toBe("bearer stale.jwt.value")
    expect(calls[1]!.headers.get("authorization")).not.toBe("bearer stale.jwt.value")
  })

  it("never throws when Apple is unreachable", async () => {
    const { cfg } = await config()
    const failing = (async () => {
      throw new TypeError("network down")
    }) as unknown as typeof fetch
    const result = await sendApns([tokenA], push, cfg, { cache: new MemoryTokenCache(), fetch: failing, now })
    expect(result).toEqual({ sent: 0, failed: 1, gone: [] })
  })

  it("reads a .p8 key pasted with literal \\n line breaks", async () => {
    const { cfg, publicKey } = await config()
    const flat = { ...cfg, privateKeyP8: cfg.privateKeyP8.replace(/\n/g, "\\n") }
    const { calls, fetchImpl } = fakeApns(() => new Response(null, { status: 200 }))
    await sendApns([tokenA], push, flat, { cache: new MemoryTokenCache(), fetch: fetchImpl, now })
    const jwt = calls[0]!.headers.get("authorization")!.replace(/^bearer /, "")
    expect((await verifyJwt(jwt, publicKey)).valid).toBe(true)
  })
})
