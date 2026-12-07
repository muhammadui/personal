/**
 * @personal/client: the platform-neutral data layer shared by the web app and (later) the phone
 * app. Local store, outbox, sync engine, note bodies, locked notes, search and reminders logic.
 * Browser adapters live in `@personal/client/browser`; test helpers in `@personal/client/testing`.
 */

// Platform adapters
export {
  globalTimers,
  staticEnvironment,
  type DatabaseAdapter,
  type Environment,
  type TimerHandle,
  type Timers,
  type Unsubscribe,
} from "./platform"
export { setArgon2id, wasmArgon2id, type Argon2id, type Argon2idParams } from "./argon2"

// Local database and store
export { PersonalDb, deleteLocalData, type DocOutboxEntry, type LocalDocUpdate, type OutboxEntry, type PageCacheRow, type Stored, type SyncStateRow, type UnknownRecord } from "./data/db"
export { Store, WriteError } from "./data/store"
export { openUserStore } from "./data/open-store"
export { isOpenableNote, PHONE_NOTE_KINDS, TEXT_NOTE_KINDS, WEB_NOTE_KINDS } from "./data/note-kind"
/** Re-exported so apps use the same Dexie instance as the store. */
export { liveQuery } from "dexie"

// Domain operations and queries
export * from "./data/actions"
export * from "./data/queries"
export { deleteList, restoreList } from "./data/list-actions"
export * from "./data/folders"
export * from "./data/tags"
export * from "./data/templates"
export { saveSettings } from "./data/settings"
export { buildSearchDocs, SearchIndex, type SearchDoc, type SearchHit } from "./data/search"
export { buildExport, type ExportFile } from "./data/export"
export {
  PURGE_AFTER_MS,
  WAITING_AFTER_MS,
  purgeLocalTombstones,
  startMaintenance,
  updateWaitingNotice,
  waitingNoticeId,
} from "./data/maintenance"

// Sync
export { SyncEngine, type EngineOptions, type SyncStatus } from "./sync/engine"
export { compactNoteDoc, docPlainText, loadDoc, openDoc, openNoteDoc, type OpenDoc, type OpenNoteDoc } from "./sync/note-docs"
export { MAX_PLAIN_TEXT, SAVE_DELAY_MS, SNAPSHOT_DELAY_MS, watchNoteText, type NoteAutosave } from "./sync/note-autosave"
// The phone ↔ editor page bridge (N-B4); the page itself imports `@personal/client/editor-bridge`.
export * from "./editor-bridge"

// Notebooks (docs/plans/notebooks-data-model.md)
export * from "./notebook"
export {
  MAX_PIN_LENGTH,
  MIN_PIN_LENGTH,
  WrongPinError,
  forgetUnlockedKeys,
  forgetUnlockedKeysWhenHidden,
  lockNote,
  removeLock,
  unlockNote,
  unlockedKey,
} from "./sync/note-lock"
export { decryptBytes, deriveNoteKey, encryptBytes, isEncrypted } from "./sync/note-crypto"
export {
  SNAPSHOT_EVERY_MS,
  maybeHourlySnapshot,
  restoreVersion,
  snapshotNote,
  versionDoc,
  versionPreview,
  versionsFor,
} from "./sync/note-versions"

// Reminders
export * from "./reminders/occurrences"

// Auth
export { MIN_PASSWORD_LENGTH, prehashPassword } from "./auth/password"

// Screen helpers shared by the web app and the phone app: labels, pickers, reminder drafts
export * from "./view/format"
export * from "./view/local-date"
export * from "./view/repeat-options"
export * from "./view/reminder-offset"
export * from "./view/reminder-draft"
export * from "./view/due-picker"
export * from "./view/highlight"
export * from "./data/screen-queries"
export * from "./data/screen-actions"
export * from "./view/list-colours"
export * from "./view/notes-view"
export * from "./view/upcoming-view"
export * from "./view/time-zones"
export * from "./view/note-templates"
