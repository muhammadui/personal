import { ids, newId, serializeHlc, type Mutation } from "@personal/core"
import { expo } from "@better-auth/expo"
import { betterAuth } from "better-auth"
import { drizzleAdapter } from "better-auth/adapters/drizzle"
import { APIError } from "better-auth/api"
import { getCookieCache } from "better-auth/cookies"
import { emailOTP } from "better-auth/plugins"
import { withUser, type Db } from "../db/client"
import { authSchema } from "../db/schema"
import { otpEmail, type EmailSender } from "../email"
import { applyPush } from "../sync/push"
import { hashPassword, verifyPassword } from "./password"

export type AuthConfig = {
  appUrl: string
  secret: string
  pepper: string
  allowedEmails: string[]
  trustedOrigins?: string[]
  rateLimit?: boolean
  /** Called after an account is deleted (wipes the user's Durable Object). */
  onUserDeleted?: (userId: string) => Promise<void>
}

/** Remove every synced row of a user (account deletion, docs/security.md). */
export async function deleteUserData(sql: Db["sql"], userId: string): Promise<void> {
  await withUser(sql, userId, async (tx) => {
    await tx`DELETE FROM records WHERE user_id = ${userId}`
    await tx`DELETE FROM doc_updates WHERE user_id = ${userId}`
    await tx`DELETE FROM mutations WHERE user_id = ${userId}`
    await tx`DELETE FROM user_sync_state WHERE user_id = ${userId}`
    await tx`DELETE FROM calendar_feeds WHERE user_id = ${userId}`
  })
}

export function parseAllowedEmails(value: string | undefined): string[] {
  return (value ?? "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean)
}

/** Settings and Inbox for a new account, written as ordinary synced records. */
export function initialRecords(userId: string, now = new Date()): Mutation[] {
  const iso = now.toISOString()
  const hlc = serializeHlc({ wall: now.getTime(), counter: 0, deviceId: "server" })
  return [
    {
      id: newId(),
      table: "settings",
      recordId: ids.settings(userId),
      op: "upsert",
      hlc,
      fields: {
        created_at: iso,
        updated_at: iso,
        theme: "system",
        timezone: "Africa/Lagos",
        default_reminder_time: "09:00",
        week_start: 1,
      },
    },
    {
      id: newId(),
      table: "lists",
      recordId: ids.inbox(userId),
      op: "upsert",
      hlc,
      fields: { created_at: iso, updated_at: iso, name: "Inbox", sort_order: 0, is_inbox: true },
    },
  ]
}

/**
 * User id from Better Auth's signed `session_data` cookie (the 5-minute cookie cache), checked
 * without building Better Auth. Null when the cookie is missing, expired or not genuine.
 */
export async function userIdFromCookieCache(headers: Headers, secret: string, appUrl: string): Promise<string | null> {
  const payload = await getCookieCache(headers, { secret, isSecure: appUrl.startsWith("https://") })
  const id = (payload as { user?: { id?: unknown } } | null)?.user?.id
  return typeof id === "string" && id.length > 0 ? id : null
}

/**
 * Origin the phone app sends (`expo-origin` header, from its `personal://` scheme). The Expo
 * plugin copies it into `origin` when a request has none, so Better Auth's origin check works
 * for the native app exactly as it does for the web app (docs/auth.md "Native apps").
 */
export const NATIVE_APP_ORIGIN = "personal://"

export function createAuth(db: Db, email: EmailSender, config: AuthConfig) {
  const allowed = new Set(config.allowedEmails)
  return betterAuth({
    appName: "Personal",
    baseURL: config.appUrl,
    basePath: "/api/auth",
    secret: config.secret,
    trustedOrigins: [config.appUrl, NATIVE_APP_ORIGIN, ...(config.trustedOrigins ?? [])],
    // Added by the Expo plugin for social sign-in, which this server does not offer. Left on, it
    // would redirect to any https URL that carries a `state` parameter.
    disabledPaths: ["/expo-authorization-proxy"],
    database: drizzleAdapter(db.db, { provider: "pg", schema: authSchema }),
    advanced: {
      // The production default, set explicitly: Better Auth otherwise skips origin and CSRF
      // checks when it detects a test run, and the API tests must check what production does.
      disableOriginCheck: false,
      database: { generateId: () => newId() },
      // Same-origin app: Lax keeps the cookie on top-level navigations and all API calls.
      defaultCookieAttributes: { sameSite: "lax" },
      // Cloudflare sets cf-connecting-ip to the real client address (clients cannot forge it
      // through Cloudflare). Without this, rate limiting falls back to one shared bucket.
      ipAddress: { ipAddressHeaders: ["cf-connecting-ip", "x-forwarded-for"] },
    },
    emailAndPassword: {
      enabled: true,
      // The device always sends a 64-char hex Argon2id prehash, never the password itself.
      minPasswordLength: 64,
      maxPasswordLength: 64,
      autoSignIn: true,
      revokeSessionsOnPasswordReset: true,
      password: {
        hash: (prehash) => hashPassword(config.pepper, prehash),
        verify: ({ hash, password }) => verifyPassword(config.pepper, hash, password),
      },
    },
    user: {
      deleteUser: {
        enabled: true,
        beforeDelete: async (user) => deleteUserData(db.sql, user.id),
        afterDelete: async (user) => {
          await config.onUserDeleted?.(user.id)
        },
      },
    },
    session: {
      expiresIn: 60 * 24 * 60 * 60,
      updateAge: 24 * 60 * 60,
      cookieCache: { enabled: true, maxAge: 5 * 60 },
    },
    rateLimit: {
      enabled: config.rateLimit ?? true,
      storage: "database",
      modelName: "rateLimit",
      window: 60,
      max: 100,
      customRules: {
        // Read-only and called on every app start; limiting it cost two database queries each time.
        "/get-session": false,
        "/sign-in/email": { window: 15 * 60, max: 5 },
        "/sign-up/email": { window: 60 * 60, max: 10 },
        "/email-otp/send-verification-otp": { window: 15 * 60, max: 5 },
        "/email-otp/reset-password": { window: 15 * 60, max: 5 },
      },
    },
    plugins: [
      // Native apps have no browser cookie jar. The app keeps the session cookies in the phone's
      // secure storage and sends them in the Cookie header, so every server path (including the
      // cookie-cache shortcut in app.ts) treats it like the web app.
      expo(),
      emailOTP({
        otpLength: 6,
        expiresIn: 10 * 60,
        sendVerificationOnSignUp: true,
        async sendVerificationOTP({ email: to, otp, type }) {
          await email.send(otpEmail(to, otp, type, config.appUrl))
        },
      }),
    ],
    databaseHooks: {
      user: {
        create: {
          async before(user) {
            if (!allowed.has(user.email.toLowerCase())) {
              throw new APIError("FORBIDDEN", { message: "Sign-up is closed on this server." })
            }
            return { data: user }
          },
          async after(user) {
            const result = await applyPush(db.sql, user.id, {
              deviceId: "server",
              mutations: initialRecords(user.id),
              docUpdates: [],
            })
            if (!result.ok || result.response.rejected.length > 0) {
              throw new Error(`Could not create initial records for ${user.id}`)
            }
          },
        },
      },
    },
  })
}

export type Auth = ReturnType<typeof createAuth>
