import { nativePushTokenSchema } from "@personal/core"

export type RegisterResult = "registered" | "no-token" | "invalid" | "failed"

/**
 * Send this phone's push token (APNs on iPhone, FCM on Android) to the server so the `UserHub`
 * can push reminders to it (docs/reminders.md "Native push"). Called on every start while signed
 * in and whenever the OS hands out a new token; the server keeps one token per device.
 * Without a Firebase project (no google-services.json) or APNs entitlement the token call fails:
 * that is logged once and local reminders keep working. Never throws.
 */
export async function registerNativePush(deps: {
  platform: "ios" | "android"
  deviceId: string
  getToken: () => Promise<string>
  baseUrl: string
  cookie: () => Promise<string>
  saveToken: (token: string) => Promise<void>
  fetch?: typeof fetch
  /** A token handed over by the OS's token-change event, instead of asking for one. */
  token?: string
}): Promise<RegisterResult> {
  let token = deps.token
  if (!token) {
    try {
      token = await deps.getToken()
    } catch (e) {
      console.log(`[push] No ${deps.platform === "android" ? "FCM" : "APNs"} token on this build; local reminders only. ${e instanceof Error ? e.message : String(e)}`)
      return "no-token"
    }
  }
  const body = nativePushTokenSchema.safeParse({ deviceId: deps.deviceId, platform: deps.platform, token })
  if (!body.success) {
    console.warn("[push] The OS gave a token the server would not accept", body.error.issues[0]?.message)
    return "invalid"
  }
  const doFetch = deps.fetch ?? fetch
  try {
    const cookie = await deps.cookie()
    const res = await doFetch(`${deps.baseUrl}/api/push/native/register`, {
      method: "POST",
      credentials: "omit",
      headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}) },
      body: JSON.stringify(body.data),
    })
    if (!res.ok) {
      console.warn(`[push] Register returned ${res.status}`)
      return "failed"
    }
    // Saved only once the server has it, so sign-out unregisters exactly what was registered.
    await deps.saveToken(body.data.token)
    return "registered"
  } catch (e) {
    console.warn("[push] Register failed (offline?)", e)
    return "failed"
  }
}
