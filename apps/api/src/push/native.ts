import type { NativeReminderPush } from "@personal/core"
import { apnsConfigFrom, sendApns, type ApnsEnv } from "./apns"
import { fcmConfigFrom, sendFcm } from "./fcm"
import type { TokenCache } from "./jwt"

/** Native push to the phone apps: APNs for iPhones, FCM for Android (docs/reminders.md "Native push"). */
export type NativePushEnv = ApnsEnv & { FCM_SERVICE_ACCOUNT_JSON?: string }
export type StoredNativeToken = { token: string; platform: "ios" | "android" }

let loggedMissing = false
/** Tests only. */
export function resetMissingConfigLog() {
  loggedMissing = false
}

/**
 * Sends one alert to every native token. Platforms without secrets are skipped, with a single log
 * line per isolate. Never throws; returns the tokens to delete.
 */
export async function sendNativePush(
  tokens: StoredNativeToken[],
  push: NativeReminderPush,
  env: NativePushEnv,
  deps: { cache: TokenCache; fetch?: typeof fetch; now?: number },
): Promise<{ sent: number; failed: number; gone: string[] }> {
  const ios = tokens.filter((t) => t.platform === "ios").map((t) => t.token)
  const android = tokens.filter((t) => t.platform === "android").map((t) => t.token)
  const apns = ios.length ? apnsConfigFrom(env) : null
  const fcm = android.length ? fcmConfigFrom(env.FCM_SERVICE_ACCOUNT_JSON) : null

  const missing = [ios.length && !apns ? "APNs" : null, android.length && !fcm ? "FCM" : null].filter(Boolean)
  if (missing.length && !loggedMissing) {
    loggedMissing = true
    console.log(`native push skipped: ${missing.join(" and ")} not configured`)
  }

  const results = await Promise.all([apns ? sendApns(ios, push, apns, deps) : null, fcm ? sendFcm(android, push, fcm, deps) : null])
  return results.reduce<{ sent: number; failed: number; gone: string[] }>(
    (acc, r) => (r ? { sent: acc.sent + r.sent, failed: acc.failed + r.failed, gone: [...acc.gone, ...r.gone] } : acc),
    { sent: 0, failed: 0, gone: [] },
  )
}
