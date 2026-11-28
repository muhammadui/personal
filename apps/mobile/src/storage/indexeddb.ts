import setGlobalVars from "indexeddbshim/src/browser-noninvasive.js"
import customOpenDatabase from "websql-configurable/custom/index.js"
import { createSqliteDriver, nextTick, type SyncSqliteOpener } from "./sqlite-driver"

/**
 * Puts a persistent IndexedDB (`indexedDB`, `IDBKeyRange`, ...) on `target`, stored in SQLite:
 * SQLite -> WebSQL (websql-configurable) -> IndexedDB (indexeddbshim).
 * Dexie and the shared data layer then run unchanged.
 */
export function installIndexedDb(target: object, open: SyncSqliteOpener): void {
  if ((target as { indexedDB?: unknown }).indexedDB) return
  const openDatabase = customOpenDatabase(createSqliteDriver(open), {
    websql: { openDelay: nextTick, transactionDelay: nextTick, executeDelay: nextTick },
  })
  setGlobalVars(target as typeof globalThis, {
    win: { openDatabase } as never,
    checkOrigin: false,
    useSQLiteIndexes: true,
    cacheDatabaseInstances: true,
  })
}
