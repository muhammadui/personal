import { createApp, type Hub } from "./app"
import { createAuth, parseAllowedEmails, userIdFromCookieCache, type Auth } from "./auth/auth"
import { createDb, type Db } from "./db/client"
import { createEmailSender } from "./email"
import type { UserHub } from "./hub/user-hub"
import { purgeTombstones } from "./purge"

export { UserHub } from "./hub/user-hub"

export type WorkerEnv = {
  ASSETS: Fetcher
  HYPERDRIVE: Hyperdrive
  USER_HUB: DurableObjectNamespace<UserHub>
  APP_URL: string
  BETTER_AUTH_SECRET: string
  PASSWORD_PEPPER: string
  ALLOWED_EMAILS?: string
  RESEND_API_KEY?: string
  VAPID_PUBLIC_KEY?: string
  VAPID_PRIVATE_JWK?: string
  VAPID_SUBJECT?: string
  /** Native push to iPhones (APNs token auth). Missing: skipped. See docs/reminders.md. */
  APNS_KEY_ID?: string
  APNS_TEAM_ID?: string
  APNS_PRIVATE_KEY_P8?: string
  APNS_BUNDLE_ID?: string
  /** "sandbox" for development builds, "production" (default) for TestFlight and App Store. */
  APNS_ENV?: string
  /** Native push to Android: the Firebase service account key file (JSON). Missing: skipped. */
  FCM_SERVICE_ACCOUNT_JSON?: string
  DEV_TRUSTED_ORIGINS?: string
  /** Local development only: "off" disables auth rate limiting. */
  AUTH_RATE_LIMIT?: string
  /** Workers Rate Limiting binding for the calendar link routes (wrangler.jsonc). Missing: no limit. */
  CALENDAR_RATE_LIMIT?: RateLimit
}

function hubFor(env: WorkerEnv): Hub {
  const stub = (userId: string) => env.USER_HUB.get(env.USER_HUB.idFromName(userId))
  return {
    afterPush: (userId, info) => stub(userId).afterPush(info),
    subscribe: (userId, input) => stub(userId).subscribe(input),
    unsubscribe: (userId, endpoint) => stub(userId).unsubscribe(endpoint),
    registerNativeToken: (userId, input) => stub(userId).registerNativeToken(input),
    unregisterNativeToken: (userId, token) => stub(userId).unregisterNativeToken(token),
    websocket: (userId, request) => stub(userId).fetch(request),
    wipe: (userId) => stub(userId).wipe(),
  }
}

export default {
  async fetch(request: Request, env: WorkerEnv, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url)
    if (!url.pathname.startsWith("/api/")) return env.ASSETS.fetch(request)

    // Build the database client and Better Auth only when a route needs them: on a cold
    // isolate, building them is most of the request's CPU time (free plan: 10 ms).
    let db: Db | undefined
    let auth: Auth | undefined
    const getDb = () => (db ??= createDb(env.HYPERDRIVE.connectionString, { max: 3 }))
    const getAuth = () =>
      (auth ??= createAuth(getDb(), createEmailSender(env.RESEND_API_KEY), {
        appUrl: env.APP_URL,
        secret: env.BETTER_AUTH_SECRET,
        pepper: env.PASSWORD_PEPPER,
        allowedEmails: parseAllowedEmails(env.ALLOWED_EMAILS),
        trustedOrigins: env.DEV_TRUSTED_ORIGINS ? env.DEV_TRUSTED_ORIGINS.split(",") : [],
        onUserDeleted: (userId) => hubFor(env).wipe(userId),
        rateLimit: env.AUTH_RATE_LIMIT !== "off",
      }))
    const app = createApp(() => ({
      get db() {
        return getDb()
      },
      get auth() {
        return getAuth()
      },
      hub: hubFor(env),
      vapidPublicKey: env.VAPID_PUBLIC_KEY,
      cachedUserId: (headers) => userIdFromCookieCache(headers, env.BETTER_AUTH_SECRET, env.APP_URL),
      defer: (work) => ctx.waitUntil(work.catch((e: unknown) => console.error("deferred work failed:", e))),
      appUrl: env.APP_URL,
      rateLimit: env.CALENDAR_RATE_LIMIT
        ? async (key) => (await env.CALENDAR_RATE_LIMIT!.limit({ key })).success
        : undefined,
    }))
    try {
      return await app.fetch(request, env, ctx)
    } finally {
      if (db) ctx.waitUntil(db.sql.end({ timeout: 5 }))
    }
  },

  async scheduled(_event: ScheduledController, env: WorkerEnv, ctx: ExecutionContext): Promise<void> {
    const db = createDb(env.HYPERDRIVE.connectionString, { max: 1 })
    ctx.waitUntil(purgeTombstones(db.sql).finally(() => db.sql.end({ timeout: 5 })))
  },
} satisfies ExportedHandler<WorkerEnv>
