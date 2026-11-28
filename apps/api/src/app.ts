import { nativePushTokenSchema, nativePushUnregisterSchema, type NativePushTokenInput, type PulledRecord } from "@personal/core"
import { Hono, type Context } from "hono"
import { z } from "zod"
import type { Auth } from "./auth/auth"
import { buildCalendar } from "./calendar/feed"
import { CALENDAR_TOKEN_RE, calendarLinkStatus, createCalendarLink, hashCalendarToken, loadCalendarRows, revokeCalendarLink } from "./calendar/store"
import type { Db } from "./db/client"
import { applyPush } from "./sync/push"
import { parsePullQuery, pull } from "./sync/pull"

export const pushSubscriptionSchema = z.strictObject({
  deviceId: z.string().regex(/^[A-Za-z0-9_]{1,64}$/),
  subscription: z.object({
    endpoint: z.url().startsWith("https://"),
    expirationTime: z.number().nullable().optional(),
    keys: z.object({ p256dh: z.string().min(1).max(200), auth: z.string().min(1).max(100) }),
  }),
})
export type PushSubscriptionInput = z.infer<typeof pushSubscriptionSchema>

/** What the API needs from the per-user Durable Object. Faked in tests. */
export interface Hub {
  afterPush(userId: string, info: { deviceId: string; changed: PulledRecord[]; changedNoteIds: string[] }): Promise<void>
  subscribe(userId: string, input: PushSubscriptionInput): Promise<void>
  unsubscribe(userId: string, endpoint: string): Promise<void>
  registerNativeToken(userId: string, input: NativePushTokenInput): Promise<void>
  unregisterNativeToken(userId: string, token: string): Promise<void>
  websocket(userId: string, request: Request): Promise<Response>
  wipe(userId: string): Promise<void>
}

export type Deps = {
  /** May be built on first use (production builds it lazily to save CPU). */
  db: Db
  /** May be built on first use (production builds it lazily to save CPU). */
  auth: Auth
  hub: Hub
  vapidPublicKey: string | undefined
  /**
   * Reads the signed session cookie cache without building Better Auth. Returns the user id,
   * or null to fall back to a full session check. Same 5-minute trust as Better Auth's own cache.
   */
  cachedUserId?: (headers: Headers) => Promise<string | null>
  /** Keep work alive after the response (ctx.waitUntil on Workers). */
  defer: (work: Promise<unknown>) => void
  /** Public address of the app, for links shown to the user (calendar link). Default: the request origin. */
  appUrl?: string
  /**
   * Rate limit for the calendar routes (Workers Rate Limiting binding in production).
   * Resolves true when the request may go ahead. Missing: no limit.
   */
  rateLimit?: (key: string) => Promise<boolean>
}

type Env = { Variables: { deps: Deps; userId: string } }

export function createApp(makeDeps: (c: Context) => Deps | Promise<Deps>) {
  const app = new Hono<Env>().basePath("/api")

  app.use("*", async (c, next) => {
    c.set("deps", await makeDeps(c))
    await next()
  })

  app.get("/health", (c) => c.json({ ok: true }))

  app.on(["GET", "POST"], "/auth/*", (c) => c.get("deps").auth.handler(c.req.raw))

  const requireUser = async (c: Context<Env>, next: () => Promise<void>) => {
    const deps = c.get("deps")
    const cached = await deps.cachedUserId?.(c.req.raw.headers).catch(() => null)
    if (cached) {
      c.set("userId", cached)
      return next()
    }
    const session = await deps.auth.api.getSession({ headers: c.req.raw.headers })
    if (!session) return c.json({ error: "unauthorized", message: "Sign in again." }, 401)
    c.set("userId", session.user.id)
    await next()
  }
  app.use("/sync/*", requireUser)
  app.use("/push/subscribe", requireUser)
  app.use("/push/unsubscribe", requireUser)
  app.use("/push/native/*", requireUser)
  app.use("/ws", requireUser)
  app.use("/calendar/link", requireUser)

  app.post("/sync/push", async (c) => {
    const body = await c.req.json().catch(() => null)
    const { db, hub, defer } = c.get("deps")
    const userId = c.get("userId")
    const result = await applyPush(db.sql, userId, body)
    if (!result.ok) return c.json({ error: "invalid", message: result.message }, 400)
    const deviceId = (body as { deviceId: string }).deviceId
    if (result.changed.length > 0 || result.changedNoteIds.length > 0) {
      defer(hub.afterPush(userId, { deviceId, changed: result.changed, changedNoteIds: result.changedNoteIds }))
    }
    return c.json(result.response)
  })

  app.get("/sync/pull", async (c) => {
    const q = parsePullQuery(c.req.query("since"), c.req.query("limit"))
    if (!q) return c.json({ error: "invalid", message: "since and limit must be non-negative integers" }, 400)
    return c.json(await pull(c.get("deps").db.sql, c.get("userId"), q.since, q.limit))
  })

  app.get("/push/vapid-public-key", (c) => {
    const key = c.get("deps").vapidPublicKey
    return key ? c.json({ key }) : c.json({ error: "unavailable", message: "Push is not configured." }, 503)
  })

  app.post("/push/subscribe", async (c) => {
    const parsed = pushSubscriptionSchema.safeParse(await c.req.json().catch(() => null))
    if (!parsed.success) return c.json({ error: "invalid", message: parsed.error.issues[0]?.message ?? "Invalid" }, 400)
    await c.get("deps").hub.subscribe(c.get("userId"), parsed.data)
    return c.json({ ok: true })
  })

  app.post("/push/unsubscribe", async (c) => {
    const parsed = z.object({ endpoint: z.url() }).safeParse(await c.req.json().catch(() => null))
    if (!parsed.success) return c.json({ error: "invalid", message: "endpoint required" }, 400)
    await c.get("deps").hub.unsubscribe(c.get("userId"), parsed.data.endpoint)
    return c.json({ ok: true })
  })

  // Phone apps: APNs (iPhone) or FCM (Android) token, stored in the user's hub beside Web Push.
  app.post("/push/native/register", async (c) => {
    const parsed = nativePushTokenSchema.safeParse(await c.req.json().catch(() => null))
    if (!parsed.success) return c.json({ error: "invalid", message: parsed.error.issues[0]?.message ?? "Invalid" }, 400)
    await c.get("deps").hub.registerNativeToken(c.get("userId"), parsed.data)
    return c.json({ ok: true })
  })

  app.post("/push/native/unregister", async (c) => {
    const parsed = nativePushUnregisterSchema.safeParse(await c.req.json().catch(() => null))
    if (!parsed.success) return c.json({ error: "invalid", message: "token required" }, 400)
    await c.get("deps").hub.unregisterNativeToken(c.get("userId"), parsed.data.token)
    return c.json({ ok: true })
  })

  app.get("/ws", (c) => {
    if (c.req.header("Upgrade")?.toLowerCase() !== "websocket") return c.json({ error: "upgrade_required" }, 426)
    return c.get("deps").hub.websocket(c.get("userId"), c.req.raw)
  })

  // Calendar link (docs/reminders.md "Calendar link", docs/security.md). The signed-in user
  // manages one private link; the feed URL itself carries the only credential (its token).
  const limited = async (c: Context<Env>, key: string) => {
    const limit = c.get("deps").rateLimit
    if (!limit || (await limit(key).catch(() => true))) return null
    return c.json({ error: "rate_limited", message: "Too many requests. Try again in a minute." }, 429, { "Retry-After": "60" })
  }

  app.get("/calendar/link", async (c) => {
    return c.json(await calendarLinkStatus(c.get("deps").db.sql, c.get("userId")), 200, { "Cache-Control": "no-store" })
  })

  app.post("/calendar/link", async (c) => {
    const tooMany = await limited(c, `calendar-link:${c.get("userId")}`)
    if (tooMany) return tooMany
    const { token, createdAt } = await createCalendarLink(c.get("deps").db.sql, c.get("userId"))
    const base = (c.get("deps").appUrl ?? new URL(c.req.url).origin).replace(/\/+$/, "")
    return c.json({ url: `${base}/api/calendar/${token}.ics`, createdAt }, 200, { "Cache-Control": "no-store" })
  })

  app.delete("/calendar/link", async (c) => {
    await revokeCalendarLink(c.get("deps").db.sql, c.get("userId"))
    return c.json({ ok: true })
  })

  app.get("/calendar/:file", async (c) => {
    const notFound = () => c.json({ error: "not_found" }, 404, { "Cache-Control": "no-store" })
    const file = c.req.param("file")
    const token = file.endsWith(".ics") ? file.slice(0, -4) : ""
    if (!CALENDAR_TOKEN_RE.test(token)) return notFound()
    const ip = c.req.header("cf-connecting-ip") ?? "unknown"
    const tooMany = await limited(c, `calendar-feed:${ip}`)
    if (tooMany) return tooMany
    const rows = await loadCalendarRows(c.get("deps").db.sql, await hashCalendarToken(token))
    if (!rows) return notFound()
    return c.body(buildCalendar(rows, Date.now()), 200, {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": 'inline; filename="personal.ics"',
      // Calendar apps poll; a few minutes of caching spares the database. Private: never in a shared cache.
      "Cache-Control": "private, max-age=300",
      "Referrer-Policy": "no-referrer",
      "X-Robots-Tag": "noindex",
    })
  })

  app.notFound((c) => c.json({ error: "not_found" }, 404))
  app.onError((e, c) => {
    console.error(e)
    return c.json({ error: "server_error", message: "Something went wrong." }, 500)
  })

  return app
}
