/**
 * Tell the server to stop sending reminders to this phone's push token, before signing out
 * (otherwise the next person to sign in on this phone could get the previous account's alerts).
 * A no-op when the phone has no token yet (native push arrives in N-B5). Never blocks sign-out.
 */
export async function unregisterNativePush(deps: {
  token: string | null
  baseUrl: string
  cookie: string
  fetch?: typeof fetch
}): Promise<"skipped" | "done" | "failed"> {
  if (!deps.token) return "skipped"
  const doFetch = deps.fetch ?? fetch
  try {
    const res = await doFetch(`${deps.baseUrl}/api/push/native/unregister`, {
      method: "POST",
      credentials: "omit",
      headers: { "content-type": "application/json", ...(deps.cookie ? { cookie: deps.cookie } : {}) },
      body: JSON.stringify({ token: deps.token }),
    })
    if (!res.ok) {
      console.warn(`Push unregister returned ${res.status}`)
      return "failed"
    }
    return "done"
  } catch (e) {
    console.warn("Push unregister failed", e)
    return "failed"
  }
}
