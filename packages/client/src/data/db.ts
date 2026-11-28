import type { HlcState, Mutation, SyncedTable, TableData } from "@personal/core"
import Dexie, { type Table } from "dexie"
import type { DatabaseAdapter } from "../platform"

/** A synced record as stored on the device: its data, its id, and the per-field HLC map. */
export type Stored<T extends SyncedTable> = TableData[T] & { id: string; _hlc: Record<string, string> }

export type OutboxEntry = {
  seq?: number
  mutation: Mutation
  created_at: number
  attempts: number
  last_error?: string
}

/** `note_id` is the doc id: a note or a notebook page. */
export type LocalDocUpdate = { id: string; note_id: string; update: Uint8Array; synced: 0 | 1; created_at: number }
export type DocOutboxEntry = { seq?: number; id: string; note_id: string; update: Uint8Array; compacts_up_to?: number }
/**
 * A pulled row for a table this build does not know (a newer app version wrote it). Kept as-is,
 * device only, and replayed through the normal merge once an upgraded build knows the table.
 */
export type UnknownRecord = {
  table: string
  id: string
  data: Record<string, unknown>
  fieldHlc: Record<string, string>
  serverVersion: number
}
/**
 * Device-only cache of a page's thumbnail (docs/plans/notebooks-data-model.md 3.5). Never synced,
 * never written for a locked notebook, and deleted when a notebook is locked.
 */
export type PageCacheRow = { page_id: string; state_hash: string; thumb: Blob | Uint8Array; updated_at: number }
export type SyncStateRow = { key: "cursor" | "hlc" | "device_id" | "last_sync_at"; value: unknown }
export type { HlcState }

/** Only pass the adapter fields that are set, so Dexie falls back to the globals for the rest. */
function dexieOptions(database: DatabaseAdapter): DatabaseAdapter {
  return {
    ...(database.indexedDB ? { indexedDB: database.indexedDB } : {}),
    ...(database.IDBKeyRange ? { IDBKeyRange: database.IDBKeyRange } : {}),
  }
}

/**
 * One IndexedDB database per signed-in user (docs/sync.md): `personal-<userId>`.
 * Typed record tables mirror docs/data-model.md; the rest are device-only.
 */
export class PersonalDb extends Dexie {
  settings!: Table<Stored<"settings">, string>
  folders!: Table<Stored<"folders">, string>
  notes!: Table<Stored<"notes">, string>
  note_pages!: Table<Stored<"note_pages">, string>
  note_versions!: Table<Stored<"note_versions">, string>
  lists!: Table<Stored<"lists">, string>
  tasks!: Table<Stored<"tasks">, string>
  tags!: Table<Stored<"tags">, string>
  note_tags!: Table<Stored<"note_tags">, string>
  task_tags!: Table<Stored<"task_tags">, string>
  attachments!: Table<Stored<"attachments">, string>
  reminders!: Table<Stored<"reminders">, string>
  reminder_occurrences!: Table<Stored<"reminder_occurrences">, string>
  notifications!: Table<Stored<"notifications">, string>
  outbox!: Table<OutboxEntry, number>
  doc_updates!: Table<LocalDocUpdate, string>
  doc_outbox!: Table<DocOutboxEntry, number>
  sync_state!: Table<SyncStateRow, string>
  unknown_records!: Table<UnknownRecord, [string, string]>
  page_cache!: Table<PageCacheRow, string>

  /** `database` picks the IndexedDB implementation; leave it out to use the browser's. */
  constructor(
    public readonly userId: string,
    database: DatabaseAdapter = {},
  ) {
    super(`personal-${userId}`, dexieOptions(database))
    this.version(1).stores({
      settings: "id",
      folders: "id, parent_id",
      notes: "id, folder_id, updated_at",
      note_versions: "id, note_id",
      lists: "id, sort_order",
      tasks: "id, list_id, due_at, status, parent_id, series_id",
      tags: "id, name",
      note_tags: "id, tag_id, note_id",
      task_tags: "id, tag_id, task_id",
      attachments: "id, note_id",
      reminders: "id, target_id, fire_at",
      reminder_occurrences: "id, reminder_id",
      notifications: "id, created_at",
      outbox: "++seq",
      doc_updates: "id, note_id, synced",
      doc_outbox: "++seq, id, note_id",
      sync_state: "key",
    })
    // v2: forward compatibility (docs/sync.md "Unknown tables"). Only adds a device-only table.
    this.version(2).stores({ unknown_records: "[table+id], table" })
    // v3: notebooks. Synced page records and the device-only thumbnail cache. `doc_updates.note_id`
    // now means "doc id": a note, or a notebook page.
    this.version(3).stores({ note_pages: "id, note_id, [note_id+rank]", page_cache: "page_id" })
  }

  /** True if this database has a local table for `name` (used to tell known from unknown tables). */
  hasTable(name: string): boolean {
    return this.tables.some((t) => t.name === name)
  }

  recordTable<T extends SyncedTable>(table: T): Table<Stored<T>, string> {
    return this.table(table) as unknown as Table<Stored<T>, string>
  }
}

/** Delete every local trace of an account (sign-out). */
export async function deleteLocalData(userId: string, database?: DatabaseAdapter): Promise<void> {
  if (database?.indexedDB) await new Dexie(`personal-${userId}`, dexieOptions(database)).delete()
  else await Dexie.delete(`personal-${userId}`)
}
