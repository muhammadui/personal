import type { SyncStatus } from "@personal/client"
import { describe, expect, it } from "vitest"
import { syncBanner, syncLabel } from "./sync-label"

const base: SyncStatus = { online: true, syncing: false, connected: true, pending: 0, lastSyncAt: null, lastError: null, needsSignIn: false }
const NOW = 1_800_000_000_000

describe("sync label and banner", () => {
  it("puts signed-out first, then offline, then syncing and waiting", () => {
    expect(syncLabel({ ...base, needsSignIn: true, online: false }, NOW)).toBe("Sign in again")
    expect(syncLabel({ ...base, online: false, pending: 2 }, NOW)).toBe("Offline · 2 waiting")
    expect(syncLabel({ ...base, online: false }, NOW)).toBe("Offline")
    expect(syncLabel({ ...base, syncing: true, pending: 3 }, NOW)).toBe("Syncing…")
    expect(syncLabel({ ...base, pending: 1 }, NOW)).toBe("1 waiting")
    expect(syncLabel(base, NOW)).toBe("Connecting…")
  })

  it("says how long ago the last sync was", () => {
    expect(syncLabel({ ...base, lastSyncAt: NOW - 10_000 }, NOW)).toBe("Synced just now")
    expect(syncLabel({ ...base, lastSyncAt: NOW - 5 * 60_000 }, NOW)).toBe("Synced 5 min ago")
    expect(syncLabel({ ...base, lastSyncAt: NOW - 3 * 3_600_000 }, NOW)).toBe("Synced earlier")
  })

  it("explains offline and signed-out states, and is quiet otherwise", () => {
    expect(syncBanner({ ...base, online: false, pending: 1 })).toEqual({
      title: "You're offline",
      body: "1 change is saved on this device and will sync when you reconnect.",
    })
    expect(syncBanner({ ...base, online: false })?.body).toBe("Saved on this device. Will sync when you're back online.")
    expect(syncBanner({ ...base, needsSignIn: true, pending: 2 })?.body).toBe("2 changes are saved on this device and will sync after you sign in.")
    expect(syncBanner(base)).toBeNull()
  })
})
