import type { EngineOptions, Environment } from "@personal/client"

/** Opens a WebSocket that sends extra headers (React Native's WebSocket takes them as a third argument). */
export type SocketWithHeaders = (url: string, headers: Record<string, string>) => WebSocket | null

export type PhoneEngineDeps = {
  baseUrl: string
  /** The stored session cookies as a Cookie header value; "" when there are none. */
  cookie: () => Promise<string>
  environment: Environment
  openSocket: SocketWithHeaders
  fetch?: typeof fetch
}

/**
 * Network options for the shared SyncEngine on a phone. The phone has no cookie jar the server
 * can rely on, so every `/api/sync/*` call and the `/api/ws` socket carry the session cookies the
 * Better Auth Expo client keeps in secure storage (docs/auth.md "Native apps"). The server then
 * treats the phone like a browser, including the signed `session_data` cookie shortcut.
 *
 * The socket factory is synchronous, so the cookie is read before `engine.start()` (`prime`) and
 * again before every API call.
 */
export function phoneEngineOptions(deps: PhoneEngineDeps): { options: EngineOptions; prime: () => Promise<void> } {
  let cookie = ""
  const read = async () => {
    cookie = await deps.cookie()
    return cookie
  }
  const cookieHeader = (value: string): Record<string, string> => (value ? { cookie: value } : {})
  return {
    prime: async () => {
      await read()
    },
    options: {
      baseUrl: deps.baseUrl,
      // The cookies travel in the header; never mix in a native cookie jar.
      credentials: "omit",
      headers: async () => cookieHeader(await read()),
      openSocket: (url) => deps.openSocket(url, cookieHeader(cookie)),
      environment: deps.environment,
      ...(deps.fetch ? { fetch: deps.fetch } : {}),
    },
  }
}
