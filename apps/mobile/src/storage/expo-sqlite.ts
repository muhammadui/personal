import { openDatabaseSync, type SQLiteBindValue } from "expo-sqlite"
import type { SyncSqlite } from "./sqlite-driver"

/** Opens a database file in the app's private storage with expo-sqlite's synchronous (JSI) API. */
export function openExpoSqlite(name: string): SyncSqlite {
  const db = openDatabaseSync(name)
  // WAL lets readers run beside the writer; NORMAL sync is crash-safe in WAL mode.
  db.execSync("PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;")
  return {
    all: (sql, args) => db.getAllSync(sql, args as SQLiteBindValue[]),
    run: (sql, args) => {
      const r = db.runSync(sql, args as SQLiteBindValue[])
      return { insertId: r.lastInsertRowId, changes: r.changes }
    },
    close: () => db.closeSync(),
  }
}
