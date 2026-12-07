# Offline-first data and sync

The local database is the source of truth for the UI. The server is a relay and a backup. The UI never waits on the network.

## Local store
- Records (folders, notes, tasks, lists, reminders, tags, settings, notifications, …): IndexedDB via Dexie, typed tables. One database per signed-in user, named `personal-<userId>`.
- Note bodies: one Yjs document per note, plus one per notebook page (doc id = `note_pages.id`; a notebook's own doc stays empty, see docs/plans/notebooks-data-model.md). Every Yjs update is stored in the Dexie table `doc_updates` (the device's own log) in the same transaction as its outbox entry. Opening a note replays its log; the log is compacted into one update now and then (a notebook page is compacted by loading the doc and encoding its state, so erased strokes are garbage-collected; `Y.mergeUpdates` would keep them).
- Search: MiniSearch index over note plain text, task titles and tags; rebuilt on start, updated on every save.
- Outbox: Dexie tables `outbox` (record mutations) and `doc_outbox` (Yjs updates), device only.
- Attachments (phase 2): OPFS, keyed by SHA-256 content hash.

## IDs and clocks
- Every record ID is a UUIDv7 created on the device. Deterministic exceptions (UUIDv5, namespace `PERSONAL_NAMESPACE` in `packages/core/ids`): settings (= user id), Inbox (`userId + ":inbox"`), next recurring task (`seriesId + ":" + nextDueISO`), reminder occurrences (`reminderId + ":" + fireAtUtcISO`), reminder notifications (`"notification:" + occurrenceId`).
- Every field write carries a hybrid logical clock (HLC) timestamp.
- HLC string format (lexicographically sortable): `<wallMs padded to 15 digits>-<counter padded to 5 digits>-<deviceId>`
  e.g. `000001793667275-00003-0193a1b2c3d4`
- HLC rules: on local event, `wall = max(now, last.wall)`; counter increments if wall unchanged, else resets to 0. On receiving a remote HLC, advance local clock past it. Implementation lives in `packages/core/hlc` with property tests.
- Every synced row stores `field_hlc` (map of field name → HLC of its last write) so conflicts resolve per field.

## Mutation shape
```ts
type Mutation = {
  id: string;            // client mutation ID, UUIDv7, unique forever
  table: SyncedTable;    // 'folders' | 'notes' | 'note_pages' | 'tasks' | 'lists' | 'tags' | 'note_tags' | 'task_tags'
                         // | 'attachments' | 'reminders' | 'reminder_occurrences' | 'notifications' | 'settings'
                         // | 'note_versions'
  recordId: string;      // id of the record
  op: 'upsert' | 'delete';
  fields: Record<string, unknown>; // only the changed fields. delete = { deleted_at: ISO }, restore = upsert { deleted_at: null }
  hlc: string;           // HLC of this write; applies to every field in `fields`
};

type DocUpdate = {
  id: string;            // UUIDv7, unique forever (idempotency)
  noteId: string;        // the doc id: a note, or a notebook page (note_pages.id)
  update: string;        // base64 Yjs update
  compactsUpTo?: number; // set when this update is a snapshot replacing every server update with server_version <= n
};
```

## Server storage
- `records(user_id, tbl, id, data jsonb, field_hlc jsonb, server_version)`; primary key `(user_id, tbl, id)`. `data` is validated per table with the Zod schemas in `packages/core`.
- `doc_updates(user_id, id, note_id, data bytea, server_version)`. `note_id` is the doc id: a note or a notebook page.
- `mutations(user_id, id, applied_at)`: idempotency log for both mutations and doc updates.
- `user_sync_state(user_id, server_version)`: per-user counter. A push locks this row (`SELECT … FOR UPDATE`) so pushes for one user are serialised and commit in version order (a puller can never skip a version).
- Row-level security on all four tables.

## The sync loop
1. A user action writes the record to Dexie and appends a Mutation to the outbox, in ONE transaction.
2. When online, the engine sends outbox items in order, in batches of up to 200, to `POST /api/sync/push`.
3. The server, per batch, in one Postgres transaction:
   - locks the user's `user_sync_state` row;
   - skips any mutation whose ID is already in `mutations` (idempotent retry);
   - for each field, writes the value only if the incoming HLC is greater than `field_hlc[field]` (`mergeMutation` in `packages/core`, shared with the client);
   - rejects an upsert that would create a record failing its full schema (`record_missing`) and any invalid mutation (`invalid`);
   - gives every changed row the next `server_version`;
   - records the mutation IDs;
   - stores doc updates in one multi-row insert, with Postgres decoding the base64 (`decode(…, 'base64')`), then deletes the rows a snapshot compacts: rows of its note with `server_version <= compactsUpTo` that came before it, including earlier rows of the same batch. The result is the same as applying the batch row by row.
4. The server tells the user's `UserHub`, which pokes the user's other connected devices over WebSocket and updates its reminder schedule.
5. Each device calls `GET /api/sync/pull?since=<cursor>` and applies returned rows with the same per-field HLC rule (`mergeRemote`), then advances its cursor. Rows from its own device are applied too (harmless; they converge).
6. Doc updates come back in the same pull feed and are applied to the local log and any open editor.

### Push
```
POST /api/sync/push
{ "deviceId": "...", "mutations": Mutation[], "docUpdates": DocUpdate[] }   // max 200 mutations, 50 doc updates
→ 200 { "applied": string[], "duplicates": string[],
        "rejected": [{ "id": string, "code": string, "message": string }],
        "serverVersion": number }
```
- Coalescing: before pushing, the engine merges pending plaintext `doc_outbox` rows per doc (a note or a notebook page) with `Y.mergeUpdates` under a fresh id (inputs up to 512 KB per merged row), in one Dexie transaction that also replaces those rows in the local log `doc_updates`. Typing offline then sends one doc update per note instead of one per keystroke. Not merged: any note with an encrypted row pending (merging needs the note key, which the engine never holds, and plaintext must never move after a lock snapshot), snapshot rows (`compactsUpTo`) and the rows queued before them. If a push's response was lost, the merged row repeats updates the server already has; Yjs applies them once, so this is harmless.
- Rejected mutations are removed from the outbox, logged, and shown as a sync notice. They never block later mutations.
- Network failure: keep the outbox, retry with exponential backoff (1 s → 60 s cap, with jitter).
- Timeouts: every sync call is abandoned after 30 s (plus 1 s per 20 kB of request body) and counts as a network failure. React Native's Android HTTP client never times out on its own, and a call on a connection that airplane mode cut could otherwise wait forever, holding back every later sync.
- 401: sync pauses until the user signs in again. Signing in again as the same account resumes the same engine (`SyncEngine.resumeAfterSignIn`): the outbox is kept and pushed, no reload needed.

### Pull
```
GET /api/sync/pull?since=<serverVersion>&limit=1000
→ 200 { "changes": [{ "table": SyncedTable, "id": string, "data": object, "fieldHlc": object, "serverVersion": number }],
        "docs": [{ "id": string, "noteId": string, "update": string, "serverVersion": number }],
        "cursor": number, "hasMore": boolean }
```
- Loop while `hasMore`. A device offline for weeks pulls the same way.
- Byte cap: doc rows in one page stop once their base64 payload passes about 2 MB (`MAX_PULL_DOC_BYTES`); the first doc row is always sent, so a page is never empty. The page ends just before the first doc row left out, records included, so every page is a gap-free run of versions and `hasMore` is true. Records are never cut by bytes.
- Postgres does the base64 (`encode(data, 'base64')` with the line breaks removed), so the Worker never converts `bytea` in JavaScript.

### Unknown tables and note kinds (forward compatibility)
A newer build may sync tables or fields an older build does not know (e.g. `note_pages`, `notes.kind`). An older build must keep syncing:
- `Store.applyRemote` never throws for a pulled row whose table this build does not sync (or has no Dexie table for). The row goes into the device-only Dexie table `unknown_records` (key `[table+id]`; `data`, `fieldHlc`, `serverVersion`), merged per field like any row, and the cursor still advances.
- When the store opens (`openUserStore`), rows in `unknown_records` whose table this build now knows are merged into their table with the normal per-field rule and deleted, in one transaction. Rows for tables still unknown stay.
- Pulled rows are not schema-validated on the device (the server validated them), so unknown fields such as `kind` are stored as they are.
- A note whose `kind` the app cannot open yet opens read-only with "Update the app to open this note." (`isOpenableNote(note, kinds)`: the web app opens `text`, `notebook` and `whiteboard`; the phone app opens `text` only until its canvas lands.)

### Triggers
- On app start, on regaining network (`online` event), on window focus, on WebSocket poke, after every local write (debounced 500 ms).
- Network changes: going offline abandons the calls in flight and closes the WebSocket; coming back online abandons calls in flight again (they may sit on the old connection), resets the backoff, opens a fresh WebSocket and syncs at once. Abandoned pushes are retried, and the server ignores ids it has already applied.
- Polling every 30 s while the app is open if the WebSocket is down.

## Conflict rules
| Data | Rule | Example |
| --- | --- | --- |
| Note body | Yjs CRDT merge; no edit lost | Laptop adds a paragraph offline, phone fixes a typo elsewhere; both survive |
| Notebook page ink | Yjs maps in the page doc: strokes are immutable blobs, so concurrent strokes union; erase wins over a concurrent move; partial erases (cuts) union; one of two concurrent moves wins, the same everywhere | Two devices draw on page 3 offline; every stroke survives |
| Page order and settings | `note_pages` records, last write wins per field; order by (rank, id) | Both reorder pages; same order everywhere |
| Record fields | Last write wins per field, by HLC | Laptop renames a task, phone changes its due date; both apply |
| Same field on two devices | Later HLC wins | Two titles; later one shows |
| Delete vs edit | `deleted_at` is its own field and only Delete/Restore write it, so an edit never undeletes. The item sits in Trash with the edit applied; restorable | Note deleted on laptop, edited on phone → in Trash with the edit |
| Recurring task completed on two devices | Completion is idempotent; the next task's ID is `uuidv5(seriesId + ":" + nextDueISO)` and the next due date comes from the previous due date, so it is created once | Two ticks → one next task |
| Locked note body (phase 1 later) | Each Yjs update is encrypted on the device before it is stored or sent; the server only sees ciphertext and still just stores the log | Merges like any other note |

## Storage persistence
- Call `navigator.storage.persist()` after sign-in; warn if refused. Show "N changes waiting to sync" in the notification centre when the outbox is older than 10 minutes and the device is online.
- iPhone: tell users to add the PWA to the home screen (installed web apps keep storage and get Web Push).

## Tests required (Gate 1)
- Property test: two or three simulated devices + the real server sync code against test Postgres; fast-check generates random operations (create, edit fields, delete, restore, doc edits), random offline periods, random delivery order and duplicates; after full sync, every device and the server hold identical data.
- Retry test: the same push batch sent twice applies once.
- Clock skew test: a device with a clock 10 minutes fast does not permanently win conflicts against a later real edit after HLC exchange.
