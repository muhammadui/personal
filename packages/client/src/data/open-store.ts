import { newId, toDeviceId } from "@personal/core"
import type { DatabaseAdapter } from "../platform"
import { PersonalDb } from "./db"
import { Store } from "./store"

/**
 * Open the signed-in user's local database and its Store. The device id is created once per
 * device and kept in the database, so it survives restarts and is gone after sign-out.
 * Kept rows from tables this build did not know before are replayed here.
 */
export async function openUserStore(userId: string, database?: DatabaseAdapter): Promise<Store> {
  const db = new PersonalDb(userId, database)
  await db.open()
  let deviceId = (await db.sync_state.get("device_id"))?.value as string | undefined
  if (!deviceId) {
    deviceId = toDeviceId(newId())
    await db.sync_state.put({ key: "device_id", value: deviceId })
  }
  const store = new Store(db, deviceId)
  // Rows a newer build wrote for tables this build now knows (docs/sync.md "Unknown tables").
  // A failure is logged and leaves the rows for the next start; it never blocks opening.
  await store.replayUnknownRecords().catch((e: unknown) => console.error("Could not apply kept records", e))
  return store
}
