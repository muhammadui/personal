import { newId, serializeHlc, type Mutation } from "@personal/core"
import postgres from "postgres"
import { afterAll, describe, expect, it } from "vitest"
import { deleteUserData } from "../src/auth/auth"
import { hashCalendarToken } from "../src/calendar/store"
import { APP_DB_URL, APP_URL, createTestServer, OWNER_URL, uniqueEmail } from "./helpers"
import { events, parseIcs, prop, unescapeText } from "./ics-check"

const emails = Array.from({ length: 12 }, (_, i) => uniqueEmail(`cal${i}`))
const server = createTestServer({ allowedEmails: emails })
afterAll(() => server.close())

const stamp = "2026-11-20T10:00:00.000Z"
let clock = Date.now() - 3_600_000
const hlc = () => serializeHlc({ wall: ++clock, counter: 0, deviceId: "devA" })
const soon = (hours: number) => new Date(Date.now() + hours * 3_600_000).toISOString()

const create = (table: string, fields: Record<string, unknown>, recordId = newId()): Mutation =>
  ({ id: newId(), table, recordId, op: "upsert", hlc: hlc(), fields: { created_at: stamp, updated_at: stamp, ...fields } }) as Mutation

const reminder = (title: string, over: Record<string, unknown> = {}, id = newId()) =>
  create("reminders", { target_type: "standalone", target_id: id, title, fire_at: soon(2), timezone: "Africa/Lagos", status: "scheduled", ...over }, id)

const task = (title: string, over: Record<string, unknown> = {}) =>
  create("tasks", { title, due_at: soon(24), due_has_time: true, priority: "none", status: "open", flagged: false, sort_order: 1, ...over })

async function account(i: number) {
  const { cookie, body } = await server.signUp(emails[i]!)
  return { cookie, userId: body!.user!.id }
}

async function push(cookie: string, mutations: Mutation[]) {
  const res = await server.request("/api/sync/push", { method: "POST", cookie, body: JSON.stringify({ deviceId: "devA", mutations, docUpdates: [] }) })
  expect(res.status).toBe(200)
}

async function createLink(cookie: string) {
  const res = await server.request("/api/calendar/link", { method: "POST", cookie })
  expect(res.status).toBe(200)
  const body = (await res.json()) as { url: string; createdAt: string }
  return { ...body, path: new URL(body.url).pathname }
}

/** The feed is fetched by calendar apps: no cookie, no Origin. */
const fetchFeed = (path: string) => server.app.request(`${APP_URL}${path}`)

async function feedText(path: string) {
  const res = await fetchFeed(path)
  expect(res.status).toBe(200)
  return res.text()
}

describe("calendar link management", () => {
  it("needs a signed-in user", async () => {
    expect((await server.request("/api/calendar/link")).status).toBe(401)
    expect((await server.request("/api/calendar/link", { method: "POST" })).status).toBe(401)
    expect((await server.request("/api/calendar/link", { method: "DELETE" })).status).toBe(401)
  })

  it("creates a link once, reports its status and never returns the token again", async () => {
    const { cookie } = await account(0)
    const before = (await (await server.request("/api/calendar/link", { cookie })).json()) as { exists: boolean; createdAt: string | null }
    expect(before).toEqual({ exists: false, createdAt: null })

    const link = await createLink(cookie)
    expect(link.url).toMatch(new RegExp(`^${APP_URL}/api/calendar/[A-Za-z0-9_-]{43}\\.ics$`))

    const statusRes = await server.request("/api/calendar/link", { cookie })
    expect(statusRes.headers.get("cache-control")).toBe("no-store")
    const status = (await statusRes.json()) as Record<string, unknown>
    expect(status).toEqual({ exists: true, createdAt: link.createdAt })
    expect(JSON.stringify(status)).not.toContain(link.path.slice(14, 57))
  })

  it("stores only the SHA-256 of the token", async () => {
    const { cookie, userId } = await account(1)
    const link = await createLink(cookie)
    const token = link.path.replace("/api/calendar/", "").replace(".ics", "")
    const owner = postgres(OWNER_URL, { max: 1, onnotice: () => {} })
    try {
      const rows = await owner<{ token_hash: string }[]>`SELECT token_hash FROM calendar_feeds WHERE user_id = ${userId}`
      expect(rows).toEqual([{ token_hash: await hashCalendarToken(token) }])
      expect(rows[0]!.token_hash).not.toContain(token)
    } finally {
      await owner.end()
    }
  })

  it("replacing the link turns the old one off; turning it off gives 404", async () => {
    const { cookie } = await account(2)
    const first = await createLink(cookie)
    expect((await fetchFeed(first.path)).status).toBe(200)
    const second = await createLink(cookie)
    expect(second.path).not.toBe(first.path)
    expect((await fetchFeed(first.path)).status).toBe(404)
    expect((await fetchFeed(second.path)).status).toBe(200)

    const off = await server.request("/api/calendar/link", { method: "DELETE", cookie })
    expect(off.status).toBe(200)
    expect((await fetchFeed(second.path)).status).toBe(404)
    expect(await (await server.request("/api/calendar/link", { cookie })).json()).toEqual({ exists: false, createdAt: null })
  })

  it("is removed with the account's data", async () => {
    const { cookie, userId } = await account(3)
    const link = await createLink(cookie)
    await deleteUserData(server.db.sql, userId)
    expect((await fetchFeed(link.path)).status).toBe(404)
  })
})

describe("GET /api/calendar/<token>.ics", () => {
  it("serves the user's active reminders and dated tasks as iCalendar", async () => {
    const { cookie } = await account(4)
    await push(cookie, [
      reminder("Call the bank, then email; Ada"),
      reminder("Done already", { status: "done" }),
      reminder("Deleted", { deleted_at: stamp }),
      reminder("Every morning", { recurrence_rule: "FREQ=DAILY", fire_at: "2026-11-01T08:00:00.000Z" }),
      task("Renew passport"),
      task("Finished task", { status: "done" }),
      task("No date", { due_at: null, due_has_time: false }),
    ])
    const link = await createLink(cookie)
    const res = await fetchFeed(link.path)
    expect(res.status).toBe(200)
    expect(res.headers.get("content-type")).toBe("text/calendar; charset=utf-8")
    expect(res.headers.get("cache-control")).toBe("private, max-age=300")
    const cal = parseIcs(await res.text())
    const titles = events(cal).map((e) => unescapeText(prop(e, "SUMMARY")!.value)).sort()
    expect(titles).toEqual(["Call the bank, then email; Ada", "Every morning", "Renew passport"])
    const daily = events(cal).find((e) => prop(e, "RRULE"))!
    expect(prop(daily, "RRULE")?.value).toBe("FREQ=DAILY")
    expect(prop(daily, "DTSTART")).toEqual({ name: "DTSTART", params: { TZID: "Africa/Lagos" }, value: "20261101T090000" })
  })

  it("never shows another user's records", async () => {
    const a = await account(5)
    const b = await account(6)
    await push(a.cookie, [reminder("Alice reminder"), task("Alice task")])
    await push(b.cookie, [reminder("Bob private reminder"), task("Bob private task")])
    const aText = await feedText((await createLink(a.cookie)).path)
    const bText = await feedText((await createLink(b.cookie)).path)
    expect(aText).toContain("Alice reminder")
    expect(aText).not.toContain("Bob")
    expect(bText).toContain("Bob private reminder")
    expect(bText).not.toContain("Alice")
  })

  it("never shows anything from a locked note", async () => {
    const { cookie } = await account(7)
    const noteId = newId()
    const lockedTask = task("Locked checklist item", { note_id: noteId })
    await push(cookie, [
      create("notes", { title: "Locked diary title", pinned: false, favourite: false, locked: true, lock_salt: "c2FsdA==", lock_check: "Y2hlY2s=" }, noteId),
      reminder("Locked diary title", { target_type: "note", target_id: noteId }),
      lockedTask,
      reminder("Locked checklist item", { target_type: "task", target_id: lockedTask.recordId }),
      reminder("Open reminder"),
    ])
    const text = await feedText((await createLink(cookie)).path)
    expect(text).not.toContain("Locked")
    const titles = events(parseIcs(text)).map((e) => prop(e, "SUMMARY")!.value).sort()
    expect(titles).toEqual(["Open reminder", "Reminder", "Reminder", "Task"])
  })

  it("returns 404 for unknown, malformed and revoked tokens", async () => {
    expect((await fetchFeed(`/api/calendar/${"A".repeat(43)}.ics`)).status).toBe(404)
    expect((await fetchFeed("/api/calendar/short.ics")).status).toBe(404)
    expect((await fetchFeed(`/api/calendar/${"A".repeat(43)}`)).status).toBe(404)
    expect((await fetchFeed(`/api/calendar/${"A".repeat(43)}.txt`)).status).toBe(404)
  })

  it("the database lets a token request read only the row whose hash it presents", async () => {
    const { cookie, userId } = await account(8)
    const link = await createLink(cookie)
    const token = link.path.replace("/api/calendar/", "").replace(".ics", "")
    const sql = postgres(APP_DB_URL, { max: 1, onnotice: () => {} })
    try {
      // No setting: nothing visible.
      expect(await sql`SELECT user_id FROM calendar_feeds`).toHaveLength(0)
      const seen = await sql.begin(async (tx) => {
        await tx`SELECT set_config('app.calendar_token_hash', ${await hashCalendarToken(token)}, true)`
        return tx<{ user_id: string }[]>`SELECT user_id FROM calendar_feeds`
      })
      expect(seen.map((r) => r.user_id)).toEqual([userId])
      // A token request cannot change or delete the row.
      const changed = await sql.begin(async (tx) => {
        await tx`SELECT set_config('app.calendar_token_hash', ${await hashCalendarToken(token)}, true)`
        return tx`DELETE FROM calendar_feeds RETURNING user_id`
      })
      expect(changed).toHaveLength(0)
    } finally {
      await sql.end()
    }
    expect((await fetchFeed(link.path)).status).toBe(200)
  })
})

describe("rate limits", () => {
  it("answers 429 when the limiter says no", async () => {
    const keys: string[] = []
    const limited = createTestServer({ allowedEmails: [emails[9]!], routeRateLimit: async (key) => (keys.push(key), false) })
    try {
      const { cookie } = await limited.signUp(emails[9]!)
      const create = await limited.request("/api/calendar/link", { method: "POST", cookie })
      expect(create.status).toBe(429)
      expect(create.headers.get("retry-after")).toBe("60")
      const feed = await limited.app.request(`${APP_URL}/api/calendar/${"A".repeat(43)}.ics`, { headers: { "cf-connecting-ip": "203.0.113.9" } })
      expect(feed.status).toBe(429)
      expect(keys).toEqual([expect.stringMatching(/^calendar-link:/), "calendar-feed:203.0.113.9"])
    } finally {
      await limited.close()
    }
  })
})
