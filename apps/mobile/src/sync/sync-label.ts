import type { SyncStatus } from "@personal/client"

/** One short phrase for the sync state, worded like the web app's header (use-sync-label.ts). */
export function syncLabel(s: SyncStatus, now: number): string {
  if (s.needsSignIn) return "Sign in again"
  if (!s.online) return s.pending > 0 ? `Offline · ${s.pending} waiting` : "Offline"
  if (s.syncing) return "Syncing…"
  if (s.pending > 0) return `${s.pending} waiting`
  if (s.lastSyncAt) {
    const minutes = Math.floor((now - s.lastSyncAt) / 60_000)
    if (minutes < 1) return "Synced just now"
    if (minutes < 60) return `Synced ${minutes} min ago`
    return "Synced earlier"
  }
  return "Connecting…"
}

/** The offline / signed-out banner text (States.dc.html), or null when there is nothing to say. */
export function syncBanner(s: SyncStatus): { title: string; body: string } | null {
  const waiting = (when: string) => `${s.pending} ${s.pending === 1 ? "change is" : "changes are"} saved on this device and will sync ${when}.`
  if (s.needsSignIn) return { title: "Sign in again to sync", body: s.pending > 0 ? waiting("after you sign in") : "Your work is saved on this device." }
  if (!s.online) return { title: "You're offline", body: s.pending > 0 ? waiting("when you reconnect") : "Saved on this device. Will sync when you're back online." }
  return null
}
