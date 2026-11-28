import { expoClient } from "@better-auth/expo/client"
import { prehashPassword } from "@personal/client"
import { emailOTPClient } from "better-auth/client/plugins"
import { createAuthClient } from "better-auth/client"
import * as SecureStore from "expo-secure-store"
import { API_URL, APP_SCHEME } from "../config/config"
import { authMessage, type AuthError } from "./auth-messages"

/**
 * Better Auth on the phone (docs/auth.md "Native apps"). The Expo plugin keeps the session
 * cookies in the phone's secure storage (Keychain / Keystore) and sends them in the Cookie
 * header with `expo-origin: personal://`. Same accounts, codes and prehash as the web app.
 */
export const authClient = createAuthClient({
  baseURL: API_URL,
  basePath: "/api/auth",
  plugins: [expoClient({ scheme: APP_SCHEME, storagePrefix: "personal", storage: SecureStore }), emailOTPClient()],
})

export type AuthUser = { id: string; email: string; name: string; emailVerified: boolean }
type AuthResult = { ok: true; user: AuthUser } | { ok: false; message: string }
type Done = { ok: true } | { ok: false; message: string }

/** The stored session cookies as a Cookie header value ("" when signed out). */
export async function sessionCookie(): Promise<string> {
  return authClient.getCookie()
}

/** Network failures (offline, server down) come back as thrown errors; turn them into messages. */
async function guard<T>(fn: () => Promise<T>, offline: T): Promise<T> {
  try {
    return await fn()
  } catch (e) {
    console.warn("Auth request failed", e)
    return offline
  }
}

const OFFLINE = "Can't reach the server. Check your connection and try again."

export function signUp(name: string, email: string, password: string): Promise<AuthResult> {
  return guard(async () => {
    const { data, error } = await authClient.signUp.email({ name, email, password: await prehashPassword(email, password) })
    if (error || !data) return { ok: false, message: authMessage(error as AuthError, "Could not create the account.") }
    return { ok: true, user: data.user as AuthUser }
  }, { ok: false, message: OFFLINE })
}

export function signIn(email: string, password: string): Promise<AuthResult> {
  return guard(async () => {
    const { data, error } = await authClient.signIn.email({ email, password: await prehashPassword(email, password) })
    if (error || !data) {
      return { ok: false, message: error?.status === 401 ? "Wrong email or password." : authMessage(error as AuthError, "Could not sign in.") }
    }
    return { ok: true, user: data.user as AuthUser }
  }, { ok: false, message: OFFLINE })
}

export function sendCode(email: string, type: "email-verification" | "forget-password"): Promise<Done> {
  return guard(async () => {
    const { error } = await authClient.emailOtp.sendVerificationOtp({ email, type })
    return error ? { ok: false, message: authMessage(error as AuthError, "Could not send the code.") } : { ok: true }
  }, { ok: false, message: OFFLINE })
}

export function verifyEmail(email: string, otp: string): Promise<Done> {
  return guard(async () => {
    const { error } = await authClient.emailOtp.verifyEmail({ email, otp })
    return error ? { ok: false, message: authMessage(error as AuthError, "That code is wrong or has expired.") } : { ok: true }
  }, { ok: false, message: OFFLINE })
}

export function resetPassword(email: string, otp: string, password: string): Promise<Done> {
  return guard(async () => {
    const { error } = await authClient.emailOtp.resetPassword({ email, otp, password: await prehashPassword(email, password) })
    return error ? { ok: false, message: authMessage(error as AuthError, "That code is wrong or has expired.") } : { ok: true }
  }, { ok: false, message: OFFLINE })
}

/** The signed-in user from the server; null when signed out; "offline" when the server can't be reached. */
export async function currentUser(): Promise<AuthUser | null | "offline"> {
  try {
    // Ask the server, not the plugin's cached copy, so an expired session is noticed.
    const { data, error } = await authClient.getSession({ query: { disableCookieCache: true } })
    if (error) return error.status ? null : "offline"
    return (data?.user as AuthUser | undefined) ?? null
  } catch {
    return "offline"
  }
}

export async function signOutOfServer(): Promise<void> {
  await authClient.signOut().catch((e: unknown) => console.warn("Sign-out request failed", e))
}
