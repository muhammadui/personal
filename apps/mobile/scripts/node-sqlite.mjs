// node:sqlite stand-in for expo-sqlite, so the storage stack can be tested in Node (Vitest).
import { DatabaseSync } from "node:sqlite"
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

/** A fresh temporary folder; returns an opener that keeps every database file inside it. */
export function nodeSqliteOpener() {
  const dir = mkdtempSync(join(tmpdir(), "personal-idb-"))
  return (name) => {
    const db = new DatabaseSync(name === ":memory:" ? name : join(dir, name))
    db.exec("PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;")
    return {
      all: (sql, args) => db.prepare(sql).all(...args),
      run: (sql, args) => {
        const r = db.prepare(sql).run(...args)
        return { insertId: Number(r.lastInsertRowid), changes: Number(r.changes) }
      },
      close: () => db.close(),
    }
  }
}
