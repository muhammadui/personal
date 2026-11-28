import type { KnownNotification, LocalAlert } from "./local-plan"
import type { NotificationsPort } from "./reschedule"

/** In-memory stand-in for expo-notifications, for tests. */
export class FakeNotifications implements NotificationsPort {
  scheduled = new Map<string, LocalAlert>()
  presented = new Map<string, KnownNotification & { title: string; body: string }>()
  calls: string[] = []

  async getScheduled() {
    return [...this.scheduled.values()].map((a) => ({ identifier: a.identifier, data: a.data }))
  }
  async getPresented() {
    return [...this.presented.values()].map((n) => ({ identifier: n.identifier, data: n.data }))
  }
  async schedule(alert: LocalAlert) {
    this.calls.push(`schedule ${alert.identifier}`)
    this.scheduled.set(alert.identifier, alert)
  }
  async present(alert: Pick<LocalAlert, "identifier" | "title" | "body" | "data">) {
    this.calls.push(`present ${alert.identifier}`)
    this.presented.set(alert.identifier, { identifier: alert.identifier, title: alert.title, body: alert.body, data: alert.data })
  }
  async cancel(identifier: string) {
    this.calls.push(`cancel ${identifier}`)
    this.scheduled.delete(identifier)
  }
  async dismiss(identifier: string) {
    this.calls.push(`dismiss ${identifier}`)
    this.presented.delete(identifier)
  }

  /** The OS delivers every scheduled alert due by `now`. */
  fireUntil(now: number) {
    for (const [id, a] of this.scheduled) {
      if (Date.parse(a.at) <= now) {
        this.scheduled.delete(id)
        this.presented.set(id, { identifier: id, title: a.title, body: a.body, data: a.data })
      }
    }
  }
}
