import { NATIVE_NOTIFICATION_CATEGORY, type NativeReminderPush } from "@personal/core"
import { importEcPrivateKey, signJwt, type TokenCache } from "./jwt"
import { REMINDER_TTL_SECONDS } from "./send"

/**
 * Apple Push Notification service, HTTP/2 provider API with token (JWT) authentication.
 * https://developer.apple.com/documentation/usernotifications/sending-notification-requests-to-apns
 */
export type ApnsConfig = {
  keyId: string
  teamId: string
  /** Contents of the .p8 file (PEM, PKCS #8, P-256). */
  privateKeyP8: string
  bundleId: string
  env: "sandbox" | "production"
}

export type ApnsEnv = {
  APNS_KEY_ID?: string
  APNS_TEAM_ID?: string
  APNS_PRIVATE_KEY_P8?: string
  APNS_BUNDLE_ID?: string
  APNS_ENV?: string
}

export type NativeSendResult = { sent: number; failed: number; gone: string[] }

/** Null when any APNs secret is missing (native push to iPhones is then skipped). */
export function apnsConfigFrom(env: ApnsEnv): ApnsConfig | null {
  const { APNS_KEY_ID, APNS_TEAM_ID, APNS_PRIVATE_KEY_P8, APNS_BUNDLE_ID } = env
  if (!APNS_KEY_ID || !APNS_TEAM_ID || !APNS_PRIVATE_KEY_P8 || !APNS_BUNDLE_ID) return null
  return {
    keyId: APNS_KEY_ID.trim(),
    teamId: APNS_TEAM_ID.trim(),
    privateKeyP8: APNS_PRIVATE_KEY_P8,
    bundleId: APNS_BUNDLE_ID.trim(),
    env: env.APNS_ENV?.trim() === "sandbox" ? "sandbox" : "production",
  }
}

export const apnsHost = (env: ApnsConfig["env"]) => (env === "sandbox" ? "https://api.sandbox.push.apple.com" : "https://api.push.apple.com")

/** Apple: refresh the provider token at most every 20 minutes and at least every 60. */
export const APNS_JWT_TTL_MS = 50 * 60 * 1000

const jwtCacheKey = (cfg: ApnsConfig) => `apns-jwt:${cfg.teamId}:${cfg.keyId}`

export async function apnsJwt(cfg: ApnsConfig, cache: TokenCache, now: number): Promise<string> {
  const key = jwtCacheKey(cfg)
  const cached = cache.get(key, now)
  if (cached) return cached
  const jwt = await signJwt({ alg: "ES256", kid: cfg.keyId }, { iss: cfg.teamId, iat: Math.floor(now / 1000) }, await importEcPrivateKey(cfg.privateKeyP8))
  cache.set(key, jwt, now + APNS_JWT_TTL_MS)
  return jwt
}

/** apns-collapse-id may be at most 64 bytes; alert keys are ~42 ASCII characters. */
const collapseId = (alertKey: string) => alertKey.slice(0, 64)

export function apnsPayload(push: NativeReminderPush) {
  const { title, body, ...data } = push
  return {
    aps: {
      alert: { title, body },
      sound: "default",
      category: NATIVE_NOTIFICATION_CATEGORY,
      // Groups an occurrence's early alert, alert and repeats together in Notification Centre.
      "thread-id": push.occurrenceId,
    },
    ...data,
  }
}

export function apnsRequest(deviceToken: string, push: NativeReminderPush, cfg: ApnsConfig, jwt: string, now: number): { url: string; init: RequestInit } {
  return {
    url: `${apnsHost(cfg.env)}/3/device/${deviceToken}`,
    init: {
      method: "POST",
      headers: {
        authorization: `bearer ${jwt}`,
        "apns-topic": cfg.bundleId,
        "apns-push-type": "alert",
        "apns-priority": "10",
        // Like Web Push: a phone that is off or offline still gets it within 24 hours.
        "apns-expiration": String(Math.floor(now / 1000) + REMINDER_TTL_SECONDS),
        // Same id as the phone's own scheduled notification, so the alert shows once.
        "apns-collapse-id": collapseId(push.alertKey),
        "content-type": "application/json",
      },
      body: JSON.stringify(apnsPayload(push)),
    },
  }
}

/** Device tokens Apple says are dead: never retry them. */
const GONE_REASONS = new Set(["BadDeviceToken", "Unregistered"])
/** The provider token was refused: sign a new one and try once more. */
const JWT_REASONS = new Set(["ExpiredProviderToken", "InvalidProviderToken"])

async function reasonOf(res: Response): Promise<string> {
  const json = (await res.json().catch(() => null)) as { reason?: unknown } | null
  return typeof json?.reason === "string" ? json.reason : ""
}

export async function sendApns(
  deviceTokens: string[],
  push: NativeReminderPush,
  cfg: ApnsConfig,
  deps: { cache: TokenCache; fetch?: typeof fetch; now?: number },
): Promise<NativeSendResult> {
  const fetchImpl = deps.fetch ?? fetch
  const now = deps.now ?? Date.now()
  const result: NativeSendResult = { sent: 0, failed: 0, gone: [] }
  if (deviceTokens.length === 0) return result

  let jwt: string
  try {
    jwt = await apnsJwt(cfg, deps.cache, now)
  } catch (e) {
    console.error("apns: could not sign the provider token:", e)
    return { ...result, failed: deviceTokens.length }
  }

  const sendOne = async (token: string, retried: boolean): Promise<void> => {
    try {
      const req = apnsRequest(token, push, cfg, jwt, now)
      const res = await fetchImpl(req.url, req.init)
      if (res.ok) {
        result.sent += 1
        return
      }
      const reason = await reasonOf(res)
      if (res.status === 410 || (res.status === 400 && GONE_REASONS.has(reason))) {
        result.gone.push(token)
      } else if (res.status === 403 && JWT_REASONS.has(reason) && !retried) {
        deps.cache.delete(jwtCacheKey(cfg))
        jwt = await apnsJwt(cfg, deps.cache, now)
        await sendOne(token, true)
      } else {
        result.failed += 1
        console.error(`apns push failed: ${res.status} ${reason}`)
      }
    } catch (e) {
      result.failed += 1
      console.error("apns push failed:", e)
    }
  }

  await Promise.all(deviceTokens.map((t) => sendOne(t, false)))
  return result
}
