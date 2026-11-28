import type { DatabaseAdapter } from "@personal/client"

/**
 * The SQLite-backed IndexedDB that `install-indexeddb.ts` put on the global object at start-up,
 * as the database adapter `@personal/client` takes (`openUserStore`, `deleteLocalData`, ...).
 */
export function phoneDatabase(target: object = globalThis): DatabaseAdapter {
  const g = target as Partial<Record<"indexedDB" | "IDBKeyRange", unknown>>
  if (!g.indexedDB || !g.IDBKeyRange) throw new Error("IndexedDB is not installed. Import ./install-indexeddb first.")
  return { indexedDB: g.indexedDB, IDBKeyRange: g.IDBKeyRange } as DatabaseAdapter
}
