import { DurableObject } from "cloudflare:workers"
import type { NativePushTokenInput, PulledRecord } from "@personal/core"
import type { PushSubscriptionInput } from "../app"
import type { TokenCache } from "../push/jwt"
import { sendNativePush, type NativePushEnv, type StoredNativeToken } from "../push/native"
import { sendPush, type StoredSubscription } from "../push/send"
import { alertContent, collectDue, initialNextAt, nextAlarmAt, reminderFromRecord, type HubReminder } from "./schedule"

export type HubEnv = NativePushEnv & {
  VAPID_PRIVATE_JWK?: string
  VAPID_SUBJECT?: string
}

/**
 * One per user. Holds the user's WebSockets (hibernation, so idle sockets cost nothing),
 * the reminder schedule, the push subscriptions, and one alarm at the next due reminder.
 * Nothing here touches Postgres, so Neon can sleep (docs/architecture.md).
 */
export class UserHub extends DurableObject<HubEnv> {
  private sql: SqlStorage

  constructor(ctx: DurableObjectState, env: HubEnv) {
    super(ctx, env)
    this.sql = ctx.storage.sql
    // Keep-alive pings are answered without waking the object (no billed duration).
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"))
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS subs (endpoint TEXT PRIMARY KEY, p256dh TEXT NOT NULL, auth TEXT NOT NULL, device_id TEXT NOT NULL, created_at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS reminders (id TEXT PRIMARY KEY, json TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS acks (occurrence_id TEXT PRIMARY KEY);
      CREATE TABLE IF NOT EXISTS sent (occurrence_id TEXT PRIMARY KEY, sent_at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS native_tokens (token TEXT PRIMARY KEY, platform TEXT NOT NULL, device_id TEXT NOT NULL, created_at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS credentials (key TEXT PRIMARY KEY, value TEXT NOT NULL, expires_at INTEGER NOT NULL);
    `)
  }

  /** APNs provider token and FCM access token, kept until shortly before they expire. */
  private readonly credentials: TokenCache = {
    get: (key, now) =>
      this.sql.exec<{ value: string }>("SELECT value FROM credentials WHERE key = ? AND expires_at > ?", key, now).toArray()[0]?.value ?? null,
    set: (key, value, expiresAt) => {
      this.sql.exec("INSERT OR REPLACE INTO credentials (key, value, expires_at) VALUES (?, ?, ?)", key, value, expiresAt)
    },
    delete: (key) => {
      this.sql.exec("DELETE FROM credentials WHERE key = ?", key)
    },
  }

  // --- WebSocket pokes -----------------------------------------------------------------

  override async fetch(request: Request): Promise<Response> {
    const deviceId = new URL(request.url).searchParams.get("deviceId") ?? "unknown"
    const pair = new WebSocketPair()
    const [client, server] = [pair[0], pair[1]]
    this.ctx.acceptWebSocket(server, [deviceId.slice(0, 64)])
    return new Response(null, { status: 101, webSocket: client })
  }

  override async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    if (message === "ping") ws.send("pong")
  }

  override async webSocketClose(ws: WebSocket, code: number): Promise<void> {
    try {
      ws.close(code === 1005 ? 1000 : code, "closing")
    } catch {
      // already closed
    }
  }

  private poke(fromDeviceId: string, noteIds: string[]) {
    const msg = JSON.stringify({ type: "poke", notes: noteIds })
    for (const ws of this.ctx.getWebSockets()) {
      if (this.ctx.getTags(ws)[0] === fromDeviceId) continue
      try {
        ws.send(msg)
      } catch {
        // socket went away; hibernation API cleans it up
      }
    }
  }

  // --- RPC from the API Worker -----------------------------------------------------------

  async afterPush(info: { deviceId: string; changed: PulledRecord[]; changedNoteIds: string[] }): Promise<void> {
    const now = Date.now()
    let scheduleChanged = false
    for (const rec of info.changed) {
      if (rec.table === "reminders") {
        const base = reminderFromRecord(rec)
        const existing = this.loadReminder(rec.id)
        // Keep progress through a recurring series unless the time or rule changed.
        const keep =
          existing &&
          existing.fireAt === base.fireAt &&
          existing.rule === base.rule &&
          existing.active === base.active &&
          JSON.stringify(existing.alerts ?? {}) === JSON.stringify(base.alerts ?? {})
        const next: HubReminder = { ...base, nextAt: keep ? existing.nextAt : initialNextAt(base, now) }
        this.sql.exec("INSERT OR REPLACE INTO reminders (id, json) VALUES (?, ?)", rec.id, JSON.stringify(next))
        scheduleChanged = true
      } else if (rec.table === "reminder_occurrences" && rec.data.acknowledged_at) {
        this.sql.exec("INSERT OR IGNORE INTO acks (occurrence_id) VALUES (?)", rec.id)
        scheduleChanged = true // stops any repeats still pending for it
      }
    }
    if (scheduleChanged) await this.setNextAlarm()
    this.poke(info.deviceId, info.changedNoteIds)
  }

  async subscribe(input: PushSubscriptionInput): Promise<void> {
    const { endpoint, keys } = input.subscription
    this.sql.exec(
      "INSERT OR REPLACE INTO subs (endpoint, p256dh, auth, device_id, created_at) VALUES (?, ?, ?, ?, ?)",
      endpoint,
      keys.p256dh,
      keys.auth,
      input.deviceId,
      Date.now(),
    )
  }

  async unsubscribe(endpoint: string): Promise<void> {
    this.sql.exec("DELETE FROM subs WHERE endpoint = ?", endpoint)
  }

  /** A device has one native token: a new token replaces the device's old one. */
  async registerNativeToken(input: NativePushTokenInput): Promise<void> {
    this.sql.exec("DELETE FROM native_tokens WHERE device_id = ? AND token != ?", input.deviceId, input.token)
    this.sql.exec(
      "INSERT OR REPLACE INTO native_tokens (token, platform, device_id, created_at) VALUES (?, ?, ?, ?)",
      input.token,
      input.platform,
      input.deviceId,
      Date.now(),
    )
  }

  async unregisterNativeToken(token: string): Promise<void> {
    this.sql.exec("DELETE FROM native_tokens WHERE token = ?", token)
  }

  /** Account deleted: forget everything this object holds. */
  async wipe(): Promise<void> {
    for (const ws of this.ctx.getWebSockets()) ws.close(1000, "account deleted")
    await this.ctx.storage.deleteAlarm()
    await this.ctx.storage.deleteAll()
  }

  // --- Reminders -----------------------------------------------------------------------

  override async alarm(): Promise<void> {
    const now = Date.now()
    const reminders = this.allReminders()
    const acked = new Set(this.sql.exec<{ occurrence_id: string }>("SELECT occurrence_id FROM acks").toArray().map((r) => r.occurrence_id))
    const sent = new Set(this.sql.exec<{ occurrence_id: string }>("SELECT occurrence_id FROM sent").toArray().map((r) => r.occurrence_id))
    const { due, updated } = collectDue(reminders, acked, sent, now)
    for (const r of updated) this.sql.exec("UPDATE reminders SET json = ? WHERE id = ?", JSON.stringify(r), r.id)

    if (due.length > 0) {
      const vapidJwk = this.env.VAPID_PRIVATE_JWK
      let subs = vapidJwk ? this.sql.exec<StoredSubscription>("SELECT endpoint, p256dh, auth FROM subs").toArray() : []
      let natives = this.sql.exec<StoredNativeToken>("SELECT token, platform FROM native_tokens").toArray()
      for (const d of due) {
        const content = alertContent(d)
        const [web, native] = await Promise.all([
          vapidJwk && subs.length
            ? sendPush(
                subs,
                // A new tag per alert, so every early alert and repeat makes a sound.
                { title: content.title, body: content.body, url: content.url, tag: content.alertKey },
                { privateJwk: vapidJwk, subject: this.env.VAPID_SUBJECT ?? "mailto:muhammadbniu@gmail.com" },
              )
            : null,
          natives.length ? sendNativePush(natives, content, this.env, { cache: this.credentials }) : null,
        ])
        for (const endpoint of web?.gone ?? []) this.sql.exec("DELETE FROM subs WHERE endpoint = ?", endpoint)
        for (const token of native?.gone ?? []) this.sql.exec("DELETE FROM native_tokens WHERE token = ?", token)
        // Do not send the next alert in this batch to a token that just came back dead.
        if (web?.gone.length) subs = subs.filter((s) => !web.gone.includes(s.endpoint))
        if (native?.gone.length) natives = natives.filter((t) => !native.gone.includes(t.token))
        this.sql.exec("INSERT OR IGNORE INTO sent (occurrence_id, sent_at) VALUES (?, ?)", d.alertKey, now)
      }
    }
    // Forget bookkeeping older than 7 days.
    this.sql.exec("DELETE FROM sent WHERE sent_at < ?", now - 7 * 86_400_000)
    await this.setNextAlarm()
  }

  private async setNextAlarm() {
    const acked = new Set(this.sql.exec<{ occurrence_id: string }>("SELECT occurrence_id FROM acks").toArray().map((r) => r.occurrence_id))
    const sent = new Set(this.sql.exec<{ occurrence_id: string }>("SELECT occurrence_id FROM sent").toArray().map((r) => r.occurrence_id))
    const at = nextAlarmAt(this.allReminders(), acked, sent)
    if (at === null) await this.ctx.storage.deleteAlarm()
    else await this.ctx.storage.setAlarm(Math.max(at, Date.now() + 1000))
  }

  private allReminders(): HubReminder[] {
    return this.sql.exec<{ json: string }>("SELECT json FROM reminders").toArray().map((r) => JSON.parse(r.json) as HubReminder)
  }

  private loadReminder(id: string): HubReminder | null {
    const row = this.sql.exec<{ json: string }>("SELECT json FROM reminders WHERE id = ?", id).toArray()[0]
    return row ? (JSON.parse(row.json) as HubReminder) : null
  }
}
