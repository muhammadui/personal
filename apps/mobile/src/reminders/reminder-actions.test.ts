import { beforeAll, describe, expect, it } from "vitest"
import type * as ClientType from "@personal/client"
import type * as CoreType from "@personal/core"
import { nodeSqliteOpener } from "../../scripts/node-sqlite.mjs"
import { FakeNotifications } from "./fake-port"
import type * as ActionsType from "./reminder-actions"
import type * as RescheduleType from "./reschedule"

// Runs on the phone's storage stack (SQLite -> WebSQL -> indexeddbshim -> Dexie) with node:sqlite
// in place of expo-sqlite. Dexie must load after indexedDB exists, hence the dynamic imports.
let client: typeof ClientType
let core: typeof CoreType
let actions: typeof ActionsType
let reschedule: typeof RescheduleType

beforeAll(async () => {
  const g = globalThis as Record<string, unknown>
  g.self ??= globalThis
  const { installIndexedDb } = await import("../storage/indexeddb")
  installIndexedDb(globalThis, nodeSqliteOpener())
  client = await import("@personal/client")
  core = await import("@personal/core")
  actions = await import("./reminder-actions")
  reschedule = await import("./reschedule")
})

const now = Date.parse("2026-11-03T10:00:00.000Z")
const clock = () => now + 2.5 * 60_000 // after the alert at the time

async function setUp() {
  const { phoneDatabase } = await import("../storage/phone-database")
  const store = await client.openUserStore(`user-${core.newId()}`, phoneDatabase())
  const id = await client.addStandaloneReminder(store, {
    title: "Call the bank",
    fireAt: "2026-11-03T10:02:00.000Z",
    timeZone: "Africa/Lagos",
    alertsBefore: [1],
    nagEveryMin: 5,
    nagCount: 3,
  })
  const port = new FakeNotifications()
  await reschedule.rescheduleLocalAlerts(port, store, () => now)
  port.fireUntil(clock()) // early alert and the alert at the time are on screen
  const occurrenceId = core.ids.reminderOccurrence(id, "2026-11-03T10:02:00.000Z")
  const shown = port.presented.get(occurrenceId)!
  return { store, port, id, occurrenceId, data: shown.data }
}

describe("Done and Snooze from the notification", () => {
  it("Done acknowledges through the outbox and stops the repeats", async () => {
    const { store, port, id, occurrenceId, data } = await setUp()
    expect(port.scheduled.size).toBe(3) // three repeats still to come
    const before = await store.pendingCount()

    expect(await actions.handleReminderAction(store, port, data, actions.ACTION_DONE, clock)).toBe("done")

    const occ = await store.db.reminder_occurrences.get(occurrenceId)
    expect(occ).toMatchObject({ acknowledged_action: "done", acknowledged_device_id: store.deviceId })
    expect((await store.db.reminders.get(id))?.status).toBe("done")
    expect(await store.pendingCount()).toBeGreaterThan(before)
    expect(port.scheduled.size).toBe(0)
    expect(port.presented.size).toBe(0)

    // A second press (listener and background task both saw it) changes nothing.
    const pending = await store.pendingCount()
    expect(await actions.handleReminderAction(store, port, data, actions.ACTION_DONE, clock)).toBe("done")
    expect(await store.pendingCount()).toBe(pending)
    store.db.close()
  })

  it("Snooze 10 min uses the shared snooze: a new reminder 10 minutes from now, scheduled here", async () => {
    const { store, port, id, data } = await setUp()
    expect(await actions.handleReminderAction(store, port, data, actions.ACTION_SNOOZE_10, clock)).toBe("snoozed")
    const reminders = await store.db.reminders.toArray()
    const snoozed = reminders.find((r) => r.id !== id)!
    expect(snoozed).toMatchObject({ status: "scheduled", fire_at: new Date(clock() + 10 * 60_000).toISOString(), nag_every_min: 5, nag_count: 3 })
    const newOcc = core.ids.reminderOccurrence(snoozed.id, snoozed.fire_at)
    expect([...port.scheduled.keys()].sort()).toEqual([newOcc, `${newOcc}@5`, `${newOcc}@10`, `${newOcc}@15`].sort())
    expect(port.presented.size).toBe(0)
    store.db.close()
  })

  it("a tap opens the app; a push for a reminder not synced yet is not guessed at", async () => {
    const { store, port, data } = await setUp()
    expect(await actions.handleReminderAction(store, port, data, actions.ACTION_OPEN, clock)).toBe("open")
    const unknown = { ...data, reminderId: core.newId() }
    expect(await actions.handleReminderAction(store, port, unknown, actions.ACTION_DONE, clock)).toBe("missing")
    expect(await actions.handleReminderAction(store, port, { hello: 1 }, actions.ACTION_DONE, clock)).toBe("ignored")
    store.db.close()
  })

  it("reads the occurrence time from a push's url when the data has no fireAt", () => {
    expect(actions.fireAtOf({ url: "/reminders/o?reminder=r&at=2026-11-03T10%3A02%3A00.000Z" })).toBe("2026-11-03T10:02:00.000Z")
    expect(actions.fireAtOf({ fireAt: "2026-11-03T10:02:00.000Z" })).toBe("2026-11-03T10:02:00.000Z")
    expect(actions.fireAtOf({})).toBeNull()
  })
})
