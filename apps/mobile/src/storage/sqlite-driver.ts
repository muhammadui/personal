/** One statement queued by websql-configurable. */
export type SqlQuery = { sql: string; args: unknown[] }
/** The result shape websql-configurable expects back for each statement. */
export type SqlResult = { error: Error | null; insertId?: number; rowsAffected?: number; rows?: unknown[] }

/** The few synchronous SQLite calls the driver needs (expo-sqlite on phones, node:sqlite in tests). */
export type SyncSqlite = {
  all(sql: string, args: unknown[]): unknown[]
  run(sql: string, args: unknown[]): { insertId: number; changes: number }
  close(): void
}

export type SyncSqliteOpener = (name: string) => SyncSqlite

/** A macrotask that runs as soon as possible (setImmediate where it exists; no native timer round trip). */
export const nextTick: (fn: () => void) => void =
  typeof setImmediate === "function" ? (fn) => void setImmediate(fn) : (fn) => void setTimeout(fn, 0)

const selectRe = /^\s*SELECT\b/i
const beginRe = /^\s*BEGIN\b/i
const endRe = /^\s*(?:END|COMMIT|ROLLBACK)\b/i

type Waiter = () => void
/** Per file: which driver holds the write lock, and who waits for it. */
const writers = new Map<string, unknown>()
const waiters = new Map<string, Waiter[]>()

/**
 * Builds a websql-configurable "custom SQLite driver" class on top of a synchronous SQLite.
 *
 * Stack: SQLite -> WebSQL (websql-configurable) -> IndexedDB (indexeddbshim) -> Dexie.
 * The contract mirrors websql-configurable's own better-sqlite3 driver:
 * - each batch runs synchronously, and the answer comes on a later macrotask, so code that
 *   keeps a transaction alive by queuing more work never starves timers;
 * - indexeddbshim can open several connections to the same file (for example the system
 *   database), so a write transaction (a batch starting with BEGIN) takes a per-file lock
 *   until its COMMIT/ROLLBACK; other writers wait instead of failing with "database is locked".
 */
export function createSqliteDriver(open: SyncSqliteOpener) {
  return class SqliteDriver {
    readonly db: SyncSqlite
    readonly file: string

    constructor(name: string) {
      this.file = name
      this.db = open(name)
    }

    exec(queries: SqlQuery[], readOnly: boolean, callback: (err: Error | null, results?: SqlResult[]) => void): void {
      const first = queries[0]
      if (first && beginRe.test(first.sql)) {
        const holder = writers.get(this.file)
        if (holder && holder !== this) {
          const list = waiters.get(this.file) ?? []
          list.push(() => this.exec(queries, readOnly, callback))
          waiters.set(this.file, list)
          return
        }
        writers.set(this.file, this)
      }

      const results: SqlResult[] = []
      for (const { sql, args } of queries) {
        const isSelect = selectRe.test(sql)
        if (readOnly && !isSelect) {
          results.push({ error: new Error("could not prepare statement (23 not authorized)") })
          continue
        }
        try {
          if (isSelect) {
            results.push({ error: null, insertId: undefined, rowsAffected: 0, rows: this.db.all(sql, args) })
          } else {
            const r = this.db.run(sql, args)
            results.push({ error: null, insertId: r.insertId, rowsAffected: r.changes, rows: [] })
          }
        } catch (e) {
          results.push({ error: e instanceof Error ? e : new Error(String(e)) })
        }
      }

      nextTick(() => {
        if (writers.get(this.file) === this && queries.some((q) => endRe.test(q.sql))) {
          writers.delete(this.file)
          const next = waiters.get(this.file)?.shift()
          if (next) next()
        }
        callback(null, results)
      })
    }

    close(cb?: (err?: Error | null) => void): void {
      try {
        this.db.close()
        cb?.(null)
      } catch (e) {
        cb?.(e instanceof Error ? e : new Error(String(e)))
      }
    }
  }
}
