import { ids, newId } from "@personal/core"
import type { Stored } from "@personal/client"
import { describe, expect, it } from "vitest"
import { FakeNotifications } from "./fake-port"
import { LOCAL_LIMIT, planLocalAlerts, type LocalPlan } from "./local-plan"
import { applyPlan, showPushedAlert } from "./reschedule"

const now = Date.parse("2026-11-03T10:00:00.000Z")
const MIN = 60_000

const reminder = (over: Partial<Stored<"reminders">> = {}): Stored<"reminders"> => ({
  id: newId(),
  _hlc: {},
  created_at: "2026-11-01T00:00:00.000Z",
  updated_at: "2026-11-01T00:00:00.000Z",
  target_type: "standalone",
  target_id: newId(),
  title: "Call the bank",
  body: null,
  fire_at: "2026-11-03T10:02:00.000Z",
  timezone: "Africa/Lagos",
  recurrence_rule: null,
  status: "scheduled",
  ...over,
})

const ack = (r: Stored<"reminders">, fireAt = r.fire_at, action: "done" | "snoozed" = "done"): Stored<"reminder_occurrences"> => ({
  id: ids.reminderOccurrence(r.id, fireAt),
  _hlc: {},
  created_at: "2026-11-03T10:00:00.000Z",
  updated_at: "2026-11-03T10:00:00.000Z",
  reminder_id: r.id,
  fire_at: fireAt,
  acknowledged_at: "2026-11-03T10:00:30.000Z",
  acknowledged_action: action,
  acknowledged_device_id: "phone",
})

async function plan(
  port: FakeNotifications,
  reminders: Stored<"reminders">[],
  occurrences: Stored<"reminder_occurrences">[] = [],
  at = now,
): Promise<LocalPlan> {
  const p = planLocalAlerts({ reminders, occurrences, now: at, scheduled: await port.getScheduled(), presented: await port.getPresented() })
  await applyPlan(port, p)
  return p
}

describe("planning local notifications", () => {
  it("schedules the early alert and the alert at the time, keyed by alert key, with the push's text", async () => {
    const r = reminder({ alerts_before: [1], body: "Ask about the card" })
    const port = new FakeNotifications()
    const p = await plan(port, [r])
    const occurrenceId = ids.reminderOccurrence(r.id, r.fire_at)
    expect(p.schedule.map((a) => [a.identifier, a.at])).toEqual([
      [`${occurrenceId}@-1`, "2026-11-03T10:01:00.000Z"],
      [occurrenceId, "2026-11-03T10:02:00.000Z"],
    ])
    // Africa/Lagos is UTC+1. Same lines as Web Push and the native push (alertContent).
    expect(p.schedule.map((a) => [a.title, a.body])).toEqual([
      ["Call the bank", "In 1 min · 11:02 am\nAsk about the card"],
      ["Call the bank", "Reminder · 11:02 am\nAsk about the card"],
    ])
    expect(p.schedule[1]?.data).toMatchObject({
      type: "reminder",
      reminderId: r.id,
      occurrenceId,
      alertKey: occurrenceId,
      fireAt: r.fire_at,
      url: `/reminders/${occurrenceId}?reminder=${r.id}&at=${encodeURIComponent(r.fire_at)}`,
    })
  })

  it("is idempotent: planning again with nothing changed does nothing", async () => {
    const port = new FakeNotifications()
    const rs = [reminder({ alerts_before: [5], nag_every_min: 5, nag_count: 3 }), reminder({ recurrence_rule: "FREQ=DAILY" })]
    expect((await plan(port, rs)).schedule.length).toBeGreaterThan(0)
    port.calls = []
    expect(await plan(port, rs)).toEqual({ schedule: [], cancel: [], dismiss: [] })
    expect(port.calls).toEqual([])
  })

  it("keeps only the soonest 60 alerts of the next 7 days (iOS allows 64)", async () => {
    // Every 30 minutes: 48 a day, 336 in a week.
    const rs = Array.from({ length: 48 }, (_, i) => reminder({ fire_at: new Date(now + (i + 1) * 30 * MIN).toISOString(), recurrence_rule: "FREQ=DAILY" }))
    const port = new FakeNotifications()
    const p = await plan(port, rs)
    expect(p.schedule).toHaveLength(LOCAL_LIMIT)
    const times = p.schedule.map((a) => a.at)
    expect(times).toEqual([...times].sort())
    expect(times[0]).toBe("2026-11-03T10:30:00.000Z")
    expect(times.at(-1)).toBe("2026-11-04T16:00:00.000Z")
    // An hour later the first two have fired; the next two join the window.
    port.fireUntil(now + 60 * MIN)
    const later = await plan(port, rs, [], now + 60 * MIN)
    expect(later.schedule.map((a) => a.at)).toEqual(["2026-11-04T16:30:00.000Z", "2026-11-04T17:00:00.000Z"])
    expect(later.cancel).toEqual([])
    expect(port.scheduled.size).toBe(LOCAL_LIMIT)
  })

  it("does not schedule beyond 7 days", async () => {
    const port = new FakeNotifications()
    const p = await plan(port, [reminder({ fire_at: "2026-11-03T12:00:00.000Z", recurrence_rule: "FREQ=DAILY" }), reminder({ fire_at: "2026-11-11T09:00:00.000Z" })])
    expect(p.schedule.map((a) => a.at.slice(0, 10))).toEqual(["2026-11-03", "2026-11-04", "2026-11-05", "2026-11-06", "2026-11-07", "2026-11-08", "2026-11-09"])
  })

  it("Done cancels the occurrence's remaining alerts and takes its shown ones off the screen", async () => {
    const r = reminder({ alerts_before: [1], nag_every_min: 5, nag_count: 2 })
    const other = reminder({ fire_at: "2026-11-03T11:00:00.000Z" })
    const port = new FakeNotifications()
    await plan(port, [r, other])
    port.fireUntil(now + 1.5 * MIN) // the early alert is on screen
    const occurrenceId = ids.reminderOccurrence(r.id, r.fire_at)
    const done = await plan(port, [{ ...r, status: "done" }, other], [ack(r)], now + 1.5 * MIN)
    expect(done.schedule).toEqual([])
    expect(done.cancel.sort()).toEqual([occurrenceId, `${occurrenceId}@5`, `${occurrenceId}@10`].sort())
    expect(done.dismiss).toEqual([`${occurrenceId}@-1`])
    expect([...port.scheduled.keys()]).toEqual([ids.reminderOccurrence(other.id, other.fire_at)])
    expect(port.presented.size).toBe(0)
  })

  it("Done on one occurrence of a repeating reminder leaves the next ones", async () => {
    const r = reminder({ fire_at: "2026-11-03T10:02:00.000Z", recurrence_rule: "FREQ=DAILY" })
    const port = new FakeNotifications()
    await plan(port, [r])
    const p = await plan(port, [r], [ack(r)])
    expect(p.cancel).toEqual([ids.reminderOccurrence(r.id, r.fire_at)])
    expect(port.scheduled.size).toBe(6)
  })

  it("Snooze adds the new reminder's alerts and drops the old ones", async () => {
    const r = reminder({ nag_every_min: 5, nag_count: 1 })
    const port = new FakeNotifications()
    await plan(port, [r])
    const snoozed = reminder({ fire_at: "2026-11-03T10:12:00.000Z", nag_every_min: 5, nag_count: 1 })
    const p = await plan(port, [{ ...r, status: "done" }, snoozed], [ack(r, r.fire_at, "snoozed")])
    const newOcc = ids.reminderOccurrence(snoozed.id, snoozed.fire_at)
    expect(p.schedule.map((a) => a.identifier)).toEqual([newOcc, `${newOcc}@5`])
    expect(p.cancel).toHaveLength(2)
    expect([...port.scheduled.keys()].sort()).toEqual([newOcc, `${newOcc}@5`].sort())
  })

  it("an edited reminder is scheduled again under the same identifier; a cancelled one is removed", async () => {
    const r = reminder()
    const port = new FakeNotifications()
    await plan(port, [r])
    const edited = await plan(port, [{ ...r, title: "Call the bank about the card" }])
    expect(edited.schedule.map((a) => a.title)).toEqual(["Call the bank about the card"])
    expect(edited.cancel).toEqual([])
    expect(port.scheduled.get(ids.reminderOccurrence(r.id, r.fire_at))?.title).toBe("Call the bank about the card")
    const cancelled = await plan(port, [{ ...r, status: "cancelled" }])
    expect(cancelled.cancel).toHaveLength(1)
    expect(port.scheduled.size).toBe(0)
  })

  it("leaves other apps' notifications and pushes for reminders not synced yet alone", async () => {
    const port = new FakeNotifications()
    port.presented.set("x", { identifier: "x", title: "t", body: "b", data: { something: 1 } })
    port.presented.set("push", { identifier: "push", title: "t", body: "b", data: { type: "reminder", reminderId: newId(), occurrenceId: newId() } })
    const p = await plan(port, [])
    expect(p).toEqual({ schedule: [], cancel: [], dismiss: [] })
  })
})

describe("a pushed alert on Android", () => {
  const r = reminder()
  const occurrenceId = ids.reminderOccurrence(r.id, r.fire_at)
  const push = { type: "reminder", reminderId: r.id, occurrenceId, alertKey: occurrenceId, title: "Call the bank", body: "Reminder · 11:02 am", url: "/reminders/x" }
  const notAcked = async () => false

  it("is shown once, replacing the local notification of the same alert that has not fired yet", async () => {
    const port = new FakeNotifications()
    await plan(port, [r])
    expect(await showPushedAlert(port, push, notAcked)).toBe("shown")
    expect(port.scheduled.size).toBe(0)
    expect([...port.presented.keys()]).toEqual([occurrenceId])
    // The phone's own alert already showed it (or expo-notifications did): not shown again.
    expect(await showPushedAlert(port, push, notAcked)).toBe("duplicate")
    expect(port.calls.filter((c) => c.startsWith("present"))).toHaveLength(1)
  })

  it("is not shown, and is taken down, when this phone already marked the occurrence done", async () => {
    const port = new FakeNotifications()
    port.presented.set(occurrenceId, { identifier: occurrenceId, title: "t", body: "b", data: push })
    expect(await showPushedAlert(port, push, async () => true)).toBe("acknowledged")
    expect(port.presented.size).toBe(0)
  })

  it("ignores pushes that are not reminders", async () => {
    expect(await showPushedAlert(new FakeNotifications(), { type: "other" }, notAcked)).toBe("ignored")
  })
})
