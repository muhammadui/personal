import type { Store } from "@personal/client"
import { isReminderData, planLocalAlerts, type KnownNotification, type LocalAlert, type LocalPlan } from "./local-plan"

/**
 * The few expo-notifications calls the reminder code uses, behind an interface so the planner
 * and the action handler are tested without a phone (`expo-port.ts` is the real one).
 */
export type NotificationsPort = {
  getScheduled(): Promise<KnownNotification[]>
  getPresented(): Promise<KnownNotification[]>
  /** Schedule at `alert.at`, identifier = alert key (replaces one with the same identifier). */
  schedule(alert: LocalAlert): Promise<void>
  /** Show now, identifier = alert key (used for pushes that arrive while the app is not running). */
  present(alert: Pick<LocalAlert, "identifier" | "title" | "body" | "data">): Promise<void>
  cancel(identifier: string): Promise<void>
  dismiss(identifier: string): Promise<void>
}

export async function applyPlan(port: NotificationsPort, plan: LocalPlan): Promise<void> {
  for (const id of plan.cancel) await port.cancel(id)
  for (const id of plan.dismiss) await port.dismiss(id)
  for (const alert of plan.schedule) await port.schedule(alert)
}

let queue: Promise<unknown> = Promise.resolve()

/**
 * Bring the OS's scheduled reminder notifications in line with the local store: the soonest 60
 * alerts of the next 7 days, nothing for occurrences that are done or snoozed. Runs one at a time.
 * Returns the plan it applied (for logs and tests). `force` schedules every alert again.
 */
export function rescheduleLocalAlerts(
  port: NotificationsPort,
  store: Store,
  now: () => number = Date.now,
  opts: { force?: boolean } = {},
): Promise<LocalPlan> {
  const run = queue.then(async () => {
    const [reminders, occurrences, scheduled, presented] = await Promise.all([
      store.db.reminders.toArray(),
      store.db.reminder_occurrences.toArray(),
      port.getScheduled(),
      port.getPresented(),
    ])
    const plan = planLocalAlerts({ reminders, occurrences, now: now(), scheduled, presented })
    // Force (exact alarms newly allowed): schedule every wanted alert again, replacing the old ones.
    if (opts.force) plan.schedule = planLocalAlerts({ reminders, occurrences, now: now(), scheduled: [], presented: [] }).schedule
    await applyPlan(port, plan)
    return plan
  })
  queue = run.catch(() => undefined)
  return run
}

/** Remove every reminder notification this app scheduled or shows (sign-out). */
export async function clearLocalAlerts(port: NotificationsPort): Promise<void> {
  for (const n of await port.getScheduled()) if (isReminderData(n.data)) await port.cancel(n.identifier)
  for (const n of await port.getPresented()) if (isReminderData(n.data)) await port.dismiss(n.identifier)
}

/**
 * Android only: a data-only push arrived and the app must show it. Shows it unless this phone
 * already shows that alert (same key; expo-notifications may have shown it already from the
 * `title` and `message` keys) or knows the occurrence is done (then it is taken down). A local notification of
 * the same alert still waiting to fire is cancelled, so the user sees it once.
 */
export async function showPushedAlert(port: NotificationsPort, data: unknown, acked: (occurrenceId: string) => Promise<boolean>): Promise<"shown" | "duplicate" | "acknowledged" | "ignored"> {
  if (!isReminderData(data) || typeof data.alertKey !== "string") return "ignored"
  const presented = await port.getPresented()
  if (await acked(data.occurrenceId)) {
    // Done on this phone before the server heard of it: take down what the OS may have shown.
    if (presented.some((n) => n.identifier === data.alertKey)) await port.dismiss(data.alertKey)
    return "acknowledged"
  }
  if (presented.some((n) => n.identifier === data.alertKey)) return "duplicate"
  const scheduled = await port.getScheduled()
  if (scheduled.some((n) => n.identifier === data.alertKey)) await port.cancel(data.alertKey)
  await port.present({ identifier: data.alertKey, title: data.title, body: data.body, data })
  return "shown"
}
