import type { NativeReminderPush } from "@personal/core"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { MemoryTokenCache } from "./jwt"
import { resetMissingConfigLog, sendNativePush, type StoredNativeToken } from "./native"
import { makeP8, makeServiceAccount } from "./test-keys"

const push: NativeReminderPush = {
  type: "reminder",
  reminderId: "r",
  occurrenceId: "o",
  alertKey: "o",
  title: "Pay bill",
  body: "Reminder · 4:00 pm",
  url: "/reminders/o",
}
const iphone: StoredNativeToken = { token: "a".repeat(64), platform: "ios" }
const android: StoredNativeToken = { token: "android-token:" + "x".repeat(40), platform: "android" }

describe("native push", () => {
  let log: ReturnType<typeof vi.spyOn>
  beforeEach(() => {
    resetMissingConfigLog()
    log = vi.spyOn(console, "log").mockImplementation(() => {})
  })
  afterEach(() => log.mockRestore())

  it("skips platforms without secrets, with one log line and no requests", async () => {
    const fetchImpl = vi.fn()
    const deps = { cache: new MemoryTokenCache(), fetch: fetchImpl as unknown as typeof fetch }
    expect(await sendNativePush([iphone, android], push, {}, deps)).toEqual({ sent: 0, failed: 0, gone: [] })
    await sendNativePush([iphone, android], push, {}, deps)
    expect(fetchImpl).not.toHaveBeenCalled()
    expect(log).toHaveBeenCalledTimes(1)
    expect(log).toHaveBeenCalledWith("native push skipped: APNs and FCM not configured")
  })

  it("sends iPhone tokens to APNs and Android tokens to FCM, and returns every dead token", async () => {
    const { pem } = await makeP8()
    const { json } = await makeServiceAccount()
    const hosts: string[] = []
    const fetchImpl = (async (url: string) => {
      hosts.push(new URL(url).host)
      if (url.includes("oauth2")) return Response.json({ access_token: "t", expires_in: 3600 })
      if (url.includes("apple")) return Response.json({ reason: "Unregistered" }, { status: 410 })
      return Response.json({ error: { status: "NOT_FOUND", details: [{ errorCode: "UNREGISTERED" }] } }, { status: 404 })
    }) as unknown as typeof fetch
    const env = { APNS_KEY_ID: "K", APNS_TEAM_ID: "T", APNS_PRIVATE_KEY_P8: pem, APNS_BUNDLE_ID: "b", FCM_SERVICE_ACCOUNT_JSON: json }
    const result = await sendNativePush([iphone, android], push, env, { cache: new MemoryTokenCache(), fetch: fetchImpl })
    expect(result.gone.sort()).toEqual([iphone.token, android.token].sort())
    expect(hosts.sort()).toEqual(["api.push.apple.com", "fcm.googleapis.com", "oauth2.googleapis.com"])
    expect(log).not.toHaveBeenCalled()
  })

  it("still sends to configured platforms when the other is missing", async () => {
    const { json } = await makeServiceAccount()
    const fetchImpl = vi.fn(async (url: string) => (url.includes("oauth2") ? Response.json({ access_token: "t", expires_in: 3600 }) : Response.json({ name: "m" })))
    const result = await sendNativePush([iphone, android], push, { FCM_SERVICE_ACCOUNT_JSON: json }, { cache: new MemoryTokenCache(), fetch: fetchImpl as unknown as typeof fetch })
    expect(result).toEqual({ sent: 1, failed: 0, gone: [] })
    expect(log).toHaveBeenCalledWith("native push skipped: APNs not configured")
  })
})
