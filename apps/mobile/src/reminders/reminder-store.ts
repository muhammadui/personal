import { openUserStore, SyncEngine, staticEnvironment, type Store } from "@personal/client"
import * as SecureStore from "expo-secure-store"
import { sessionCookie } from "../auth/auth-client"
import { API_URL } from "../config/config"
import { phoneDatabase } from "../storage/phone-database"
import { LAST_USER_KEY } from "../session/session-provider"
import { phoneEngineOptions } from "../sync/phone-engine-options"

type Live = { store: Store; syncNow: () => Promise<void> }
let live: Live | null = null

/** The signed-in session sets this, so notification actions use its store and engine. */
export function setLiveReminderStore(next: Live | null): void {
  live = next
}

/**
 * Run `fn` with the signed-in user's store: the open session's when the app is running, or a
 * store opened just for this when the OS started the app in the background for a notification
 * action or a push. In the second case one sync is tried afterwards (it fails quietly offline;
 * the outbox keeps the change for the next sync). Returns null when nobody is signed in.
 */
export async function withReminderStore<T>(fn: (store: Store) => Promise<T>, opts: { sync?: boolean } = {}): Promise<T | null> {
  if (live) {
    const result = await fn(live.store)
    if (opts.sync) void live.syncNow().catch(() => undefined)
    return result
  }
  const raw = await SecureStore.getItemAsync(LAST_USER_KEY).catch(() => null)
  const userId = raw ? (JSON.parse(raw) as { id?: string }).id : undefined
  if (!userId) return null
  const store = await openUserStore(userId, phoneDatabase())
  try {
    const result = await fn(store)
    if (opts.sync) {
      const { options, prime } = phoneEngineOptions({ baseUrl: API_URL, cookie: sessionCookie, environment: staticEnvironment, openSocket: () => null })
      await prime().catch(() => undefined)
      // One run, no retries: the engine is never started.
      await new SyncEngine(store, options).syncNow().catch((e: unknown) => console.log("[reminders] Background sync failed; it runs on next open", e))
    }
    return result
  } finally {
    store.db.close()
  }
}
