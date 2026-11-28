import { openDatabaseSync, type SQLiteBindValue, type SQLiteDatabase } from "expo-sqlite"
import type { SyncSqlite } from "./sqlite-driver"

/** Every connection the storage stack opened, by file name (indexeddbshim opens one per database). */
const connections = new Map<string, Set<SQLiteDatabase>>()

/** Opens a database file in the app's private storage with expo-sqlite's synchronous (JSI) API. */
export function openExpoSqlite(name: string): SyncSqlite {
  const db = openDatabaseSync(name)
  // WAL lets readers run beside the writer; NORMAL sync is crash-safe in WAL mode.
  // secure_delete zeroes pages as they are freed (see wipeDeletedSqlite).
  db.execSync("PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA secure_delete = ON;")
  const set = connections.get(name) ?? new Set<SQLiteDatabase>()
  set.add(db)
  connections.set(name, set)
  return {
    all: (sql, args) => db.getAllSync(sql, args as SQLiteBindValue[]),
    run: (sql, args) => {
      const r = db.runSync(sql, args as SQLiteBindValue[])
      return { insertId: r.lastInsertRowId, changes: r.changes }
    },
    close: () => {
      set.delete(db)
      db.closeSync()
    },
  }
}

/**
 * After `deleteLocalData` (sign-out), the shim has dropped the account's tables but SQLite keeps
 * the file, and old copies of the pages can stay readable in the file and its write-ahead log.
 * This rewrites each matching file to its minimal size (VACUUM) and empties the log, so nothing
 * of the signed-out account is left on the phone. Returns the files it cleaned.
 */
export function wipeDeletedSqlite(matches: (fileName: string) => boolean): string[] {
  const cleaned: string[] = []
  for (const [name, set] of connections) {
    if (!matches(name)) continue
    const db = set.values().next().value ?? openDatabaseSync(name)
    db.execSync("VACUUM; PRAGMA wal_checkpoint(TRUNCATE);")
    if (!set.has(db)) db.closeSync()
    cleaned.push(name)
  }
  return cleaned
}
