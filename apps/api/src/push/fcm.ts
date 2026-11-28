import { NATIVE_NOTIFICATION_CATEGORY, NATIVE_NOTIFICATION_CHANNEL, type NativeReminderPush } from "@personal/core"
import type { NativeSendResult } from "./apns"
import { importRsaPrivateKey, signJwt, type TokenCache } from "./jwt"
import { REMINDER_TTL_SECONDS } from "./send"

/**
 * Firebase Cloud Messaging HTTP v1 API, authorised with an OAuth access token obtained from a
 * service-account JWT (RS256). https://firebase.google.com/docs/cloud-messaging/send-message
 */
export type FcmConfig = {
  projectId: string
  clientEmail: string
  privateKey: string
  privateKeyId?: string
  tokenUri: string
}

const GOOGLE_TOKEN_URI = "https://oauth2.googleapis.com/token"
const SCOPE = "https://www.googleapis.com/auth/firebase.messaging"

/** Null when FCM_SERVICE_ACCOUNT_JSON is missing or unreadable (native push to Android is then skipped). */
export function fcmConfigFrom(json: string | undefined): FcmConfig | null {
  if (!json) return null
  try {
    const sa = JSON.parse(json) as Record<string, unknown>
    const { project_id, client_email, private_key, private_key_id, token_uri } = sa
    if (typeof project_id !== "string" || typeof client_email !== "string" || typeof private_key !== "string") return null
    return {
      projectId: project_id,
      clientEmail: client_email,
      privateKey: private_key,
      privateKeyId: typeof private_key_id === "string" ? private_key_id : undefined,
      // Only Google's own token endpoint is ever called.
      tokenUri: token_uri === GOOGLE_TOKEN_URI ? token_uri : GOOGLE_TOKEN_URI,
    }
  } catch {
    return null
  }
}

/** Refresh the access token this long before Google says it expires. */
export const FCM_TOKEN_MARGIN_MS = 5 * 60 * 1000

const tokenCacheKey = (cfg: FcmConfig) => `fcm-token:${cfg.clientEmail}:${cfg.privateKeyId ?? ""}`

export async function fcmAssertion(cfg: FcmConfig, now: number): Promise<string> {
  const iat = Math.floor(now / 1000)
  const header: Record<string, unknown> = { alg: "RS256", typ: "JWT" }
  if (cfg.privateKeyId) header.kid = cfg.privateKeyId
  return signJwt(header, { iss: cfg.clientEmail, scope: SCOPE, aud: cfg.tokenUri, iat, exp: iat + 3600 }, await importRsaPrivateKey(cfg.privateKey))
}

export async function fcmAccessToken(cfg: FcmConfig, cache: TokenCache, fetchImpl: typeof fetch, now: number): Promise<string> {
  const key = tokenCacheKey(cfg)
  const cached = cache.get(key, now)
  if (cached) return cached
  const res = await fetchImpl(cfg.tokenUri, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: await fcmAssertion(cfg, now) }).toString(),
  })
  const json = (await res.json().catch(() => null)) as { access_token?: unknown; expires_in?: unknown } | null
  if (!res.ok || typeof json?.access_token !== "string") throw new Error(`fcm: token request failed (${res.status})`)
  const expiresIn = typeof json.expires_in === "number" ? json.expires_in : 3600
  cache.set(key, json.access_token, now + expiresIn * 1000 - FCM_TOKEN_MARGIN_MS)
  return json.access_token
}

/**
 * A data-only, high-priority message: Android wakes the app, which shows the notification itself
 * with the Done and Snooze buttons (category `reminder`) and `tag` = alert key, the same id as the
 * phone's own scheduled notification, so the alert shows once. FCM's collapse key is the alert key too.
 * `message` (the body again) and `channelId` are the keys expo-notifications reads when it shows a
 * data message itself while the app is in the background or closed.
 */
export function fcmMessage(registrationToken: string, push: NativeReminderPush) {
  return {
    message: {
      token: registrationToken,
      data: { ...push, message: push.body, categoryId: NATIVE_NOTIFICATION_CATEGORY, channelId: NATIVE_NOTIFICATION_CHANNEL, tag: push.alertKey },
      android: { priority: "HIGH", ttl: `${REMINDER_TTL_SECONDS}s`, collapse_key: push.alertKey },
    },
  }
}

type FcmError = { error?: { status?: string; details?: { errorCode?: string }[] } }

async function errorOf(res: Response): Promise<{ status: string; code: string }> {
  const json = (await res.json().catch(() => null)) as FcmError | null
  return { status: json?.error?.status ?? "", code: json?.error?.details?.find((d) => d.errorCode)?.errorCode ?? "" }
}

export async function sendFcm(
  registrationTokens: string[],
  push: NativeReminderPush,
  cfg: FcmConfig,
  deps: { cache: TokenCache; fetch?: typeof fetch; now?: number },
): Promise<NativeSendResult> {
  const fetchImpl = deps.fetch ?? fetch
  const now = deps.now ?? Date.now()
  const result: NativeSendResult = { sent: 0, failed: 0, gone: [] }
  if (registrationTokens.length === 0) return result

  let accessToken: string
  try {
    accessToken = await fcmAccessToken(cfg, deps.cache, fetchImpl, now)
  } catch (e) {
    console.error("fcm: could not get an access token:", e)
    return { ...result, failed: registrationTokens.length }
  }
  const url = `https://fcm.googleapis.com/v1/projects/${encodeURIComponent(cfg.projectId)}/messages:send`

  const sendOne = async (token: string, retried: boolean): Promise<void> => {
    try {
      const res = await fetchImpl(url, {
        method: "POST",
        headers: { authorization: `Bearer ${accessToken}`, "content-type": "application/json" },
        body: JSON.stringify(fcmMessage(token, push)),
      })
      if (res.ok) {
        result.sent += 1
        return
      }
      const err = await errorOf(res)
      if (res.status === 404 || err.code === "UNREGISTERED") {
        result.gone.push(token)
      } else if (res.status === 401 && !retried) {
        deps.cache.delete(tokenCacheKey(cfg))
        accessToken = await fcmAccessToken(cfg, deps.cache, fetchImpl, now)
        await sendOne(token, true)
      } else {
        result.failed += 1
        console.error(`fcm push failed: ${res.status} ${err.status} ${err.code}`)
      }
    } catch (e) {
      result.failed += 1
      console.error("fcm push failed:", e)
    }
  }

  await Promise.all(registrationTokens.map((t) => sendOne(t, false)))
  return result
}
