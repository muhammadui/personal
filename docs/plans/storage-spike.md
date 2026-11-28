# Storage spike: can the phone app use the web app's data code? (N-A1)

Date: 28 November 2026. Branch: `worktree-agent-ae1a80214d0eec719`.

## Verdict: adopt

The phone app can use the same data code as the web app. The code that saves notes and tasks ran without changes on an Android phone emulator and an iPhone simulator. Every check passed on both.

It needed four small fixes around it. None of them touch the data code itself. They are listed below, with what could go wrong.

## In plain English

**What we tested.** The web app keeps your notes and tasks in a database inside the browser. The phone app has no browser. We put a small database (SQLite, the one almost every phone app uses) underneath, plus a translation layer that makes it look like the browser's database. Then we ran the real web app code on top.

**What we checked, on both phones:**

- A change and its "waiting to sync" entry are saved together, or not at all. Passed.
- If something fails halfway, nothing is saved. Passed.
- Note contents (stored as raw bytes) come back exactly as saved. Passed.
- The screen updates by itself when data changes. Passed.
- 5,000 tasks can be saved, read, searched and counted. Passed.
- Data is still there after the app is killed and opened again. Passed.

**How fast is it?** Fast enough for daily use. Saving one change takes about 4 to 14 thousandths of a second. Opening a list of 500 tasks takes about 2 hundredths of a second. Saving 5,000 tasks at once takes 1 to 3 seconds; that only happens on the first sync of a big account. It is slower than a browser, but you will not notice it when you tap.

**What went wrong first, and how it was fixed:**

1. The phone's JavaScript engine (Hermes) runs our "wait for the database" code in a slightly different way. The database lost track of which save it was in. A change and its sync entry were saved separately. That breaks a core rule of the app. Fixed by changing how our own code is compiled for the phone.
2. Two building blocks the web gets for free were missing on the phone (secure random numbers and one list function). Added.
3. The translation layer had a bug: it returned only the first 100 matches when many items share a value (for example, 500 tasks in one list). Fixed with a two-line patch.
4. The translation layer waited one screen frame (16 thousandths of a second) before every database step. That made reads 50 times slower. Fixed with a one-line patch.

**What could go wrong later.** Fix 1 is the delicate one. If a future update changes how the phone app is compiled, saves could silently split again. So the next step should make the app check this at start-up, and refuse to save if the check fails. The test screen already contains that check.

## Technical section

### Stack

```
Dexie 4.4.7 (unchanged)           PersonalDb + Store, copied verbatim from apps/app/src/data
indexeddbshim 19.0.8 (patched)    IndexedDB API on top of WebSQL
websql-configurable 4.1.0 (patched) WebSQL API (transactions, BEGIN/COMMIT/ROLLBACK) on a sync driver
apps/mobile/src/storage/sqlite-driver.ts   our driver: exec(batch) -> synchronous SQLite calls
expo-sqlite 58 (sync JSI API)      one SQLite file per database in the app's private storage, WAL mode
```

- `installIndexedDb()` sets `globalThis.indexedDB` / `IDBKeyRange` before Dexie loads (`apps/mobile/index.ts` imports it first). `db.ts` and `store.ts` run byte-for-byte unchanged (`src/spike/db.ts`, `src/spike/store.ts` are copies with one header line).
- websql-configurable and indexeddbshim are the same maintainer's pair; the shim relies on websql-configurable's non-standard 4th transaction callback to defer the commit until IndexedDB requests are done. That is why websql-configurable is used rather than react-native-sqlite-2 (old bridge, unmaintained since Dec 2025, plain WebSQL semantics) or op-sqlite (fast, but would need the same WebSQL layer written by hand).
- The same stack runs in Vitest on `node:sqlite` (`src/storage/indexeddb.test.ts`): 8 tests covering record + outbox, rollback on a failed hook, rollback after completed puts, `Uint8Array`, `liveQuery`, an indexed query past 100 rows, and reopen.

### Results (all checks pass on both platforms)

Device timings are from the on-device screen (`personal://storage-test`). Emulator and simulator run on an Apple Silicon Mac, so real phones will differ. Ranges are over 2 to 3 runs. The Mac was also compiling or running the other emulator during some runs, so the numbers are noisy. Release builds were not faster than debug builds here, so the time goes into SQLite, the shim and host load, not JavaScript speed.

| Step | iOS sim (iPhone 17 Pro), debug | iOS sim, release | Android emu (Pixel 7a, API 37), debug | Android emu, release |
| --- | --- | --- | --- | --- |
| `bulkPut` 5,000 tasks, one transaction | 1,137 – 2,848 ms | 2,862 – 3,052 ms | 1,583 – 1,903 ms | 2,295 – 2,519 ms |
| `toArray` 5,000 tasks | 83 – 199 ms | 263 – 267 ms | 140 – 177 ms | 160 – 281 ms |
| `bulkGet` 5,000 by id | 346 – 776 ms | 836 – 1,058 ms | 517 – 663 ms | 528 – 747 ms |
| `where("list_id").equals(x)`, 500 rows | 21 – 48 ms | 40 – 53 ms | 14 – 18 ms | 21 – 32 ms |
| `count()` (5,000 rows) | 14 – 23 ms | 34 – 36 ms | 38 – 42 ms | 36 – 57 ms |
| 200 single `get`s, one transaction each | 71 ms (0.4 ms each) | 109 – 126 ms (0.5 – 0.6 ms each) | 84 – 100 ms (0.4 – 0.5 ms each) | 68 – 104 ms (0.3 – 0.5 ms each) |
| 200 `Store.update`s (record + HLC + outbox), one transaction each | 1,314 ms (6.6 ms each) | 2,582 – 2,879 ms (13 – 14 ms each) | 860 – 1,393 ms (4.3 – 7.0 ms each) | 1,405 – 1,554 ms (7.0 – 7.8 ms each) |
| `orderBy("due_at").limit(50)` | 3 ms | 7 – 9 ms | 2 – 4 ms | 3 ms |
| `liveQuery` update after a write | 33 ms | 17 – 34 ms | 33 ms | 230 – 377 ms (see open questions) |
| Data after kill and reopen | yes (launches 1 → 2 → 3) | yes (launches 5 → 6 → 7 → 8) | yes (launches 1 → 2) | yes (launches 2 → 3 → 4 → 5) |

Rough rates: 1,600 – 4,400 rows/s for bulk writes, 17,000 – 60,000 rows/s for bulk reads, 70 – 230 single user writes/s.


"Kill" was `xcrun simctl terminate` on iOS and `adb shell am force-stop` on Android: the process ends without a clean shutdown, then the app is started again and finds the previous launch's record, outbox entry and bytes.

### What it took (and why)

1. **Dexie loses the transaction after `await` with Hermes' native async functions.** On-device diagnostic: inside `db.transaction("rw", …, async () => …)`, `Dexie.currentTransaction` was the transaction at the start and *gone* after the first `await`. Later writes ran in their own implicit transactions, so `Store.write` put the record and the outbox entry in separate transactions (`PrematureCommitError`, and rollback checks failed). This silently breaks CLAUDE.md rule 2. Dexie's zone tracking detects `AsyncFunction` and "echoes" the zone through native promise ticks; Hermes' await timing does not match, so the echo misses.
   Fix: `apps/mobile/babel.config.js` compiles *our own* async functions (app code and workspace packages, not `node_modules`) with `@babel/plugin-transform-async-to-generator`. Dexie follows those (they `.then` on the global Promise). Applying the old `hermes-v0` profile to everything instead broke `eventtargeter` (class transform), so the override is scoped. After the fix the diagnostic shows the transaction kept across three awaits on both platforms.
2. **Hermes gaps:** no `crypto.getRandomValues` (uuid → record ids) and no `Array.prototype.toSorted` (indexeddbshim). Polyfilled in `src/storage/polyfills.ts` (`expo-crypto` provides `getRandomValues`).
3. **websql-configurable uses the RegExp `v` flag**, which Hermes cannot run (`massageSQLResult` threw, so every write transaction rolled back: "no such table: dbVersions"). `patches/websql-configurable@4.1.0.patch` changes four `/…/iv` to `/…/i` (same meaning for these ASCII patterns). Babel's unicode-sets transform did not reach this file through Metro, so a patch was the reliable fix.
4. **indexeddbshim bugs/costs** (`patches/indexeddbshim@19.0.8.patch`):
   - `getAll` on a non-unique index returned only the first 100 rows (`cursorPreloadPackSize`) when many rows share a key: `collectAll` never set `__primaryKey`, so the continuation query skipped the rest. Reproduced in Node too, so it affects every platform using 19.0.8. Worth reporting upstream.
   - Each transaction started with `setTimeout(…, 0)`. React Native runs zero-delay timers on the next frame, so every transaction cost about 16 ms (200 single gets took 3.3 s). Now started with `queueMicrotask`; 200 gets take 70 – 100 ms. Requests queued later in the same promise chain are still picked up by the shim's existing keep-alive wait.
5. **Driver:** indexeddbshim opens more than one connection to the same file (the system database), so the driver keeps a per-file write lock between `BEGIN` and `COMMIT`/`ROLLBACK`, like websql-configurable's own better-sqlite3 driver. Batches run synchronously through expo-sqlite's JSI API and answer on `setImmediate` (a microtask in React Native's new architecture).

### Why "adopt" and not "fall back to a storage port"

- The rule this phase is built on is one data layer. With this stack, `PersonalDb`, `Store`, the sync engine, queries and `liveQuery` hooks move to `packages/client` as they are, and the phone gets the same tested merge and outbox code. A storage port would mean a second implementation of every query and transaction, which is exactly the risk the plan wants to avoid.
- Correctness checks that matter for sync (atomic record + outbox, rollback, bytes, reopen) pass on both platforms, and the Node test runs the same stack in CI.
- Speed is acceptable: a user write is 4 – 14 ms, list queries are tens of milliseconds, first sync of 5,000 records costs a few seconds once.

### Conditions for adopting (do these in N-A2 / N-B2)

1. **Start-up self-test.** Run the "transaction still current after an await" check when the app opens. If it fails, show an error and do not write. This catches a future Babel/Expo/Hermes change that would silently split transactions.
2. **Keep the on-device test screen** (move it to a developer menu) and run it after every Expo SDK or Hermes upgrade.
3. **Keep the two patches small and documented,** and report both indexeddbshim issues and the `v`-flag issue upstream so the patches can go.
4. **`packages/client` must be inside the Babel override** in `apps/mobile/babel.config.js` (it already matches `packages/`).

**Status (N-B2):** conditions 1, 2 and 4 are done. The self-test runs at every start (`apps/mobile/src/storage/self-test.ts`, 0.3–0.6 s on the Android emulator). Removing `packages/` from the Babel override made it fail on the emulator (`PrematureCommitError` in `Store.create`) and the app showed "This version can't save safely", which proves both that Metro hands the override the real `packages/client` paths and that the check catches the failure. The test screen is still at `personal://storage-test` and now runs the real `@personal/client` code. Condition 3 (reporting upstream) is still open.

### Open questions and what was not verified

- **Real phones:** only an emulator and a simulator were used. Real low-end Android phones will be slower.
- **`liveQuery` latency in the Android release build** was 230 – 377 ms after a write (33 ms in debug). The test runs right as the app starts, so start-up work may be the cause; not investigated. Check it with the real screens before relying on it.
- **Large blobs:** values are stored as JSON text by indexeddbshim (typeson), so a `Uint8Array` costs more than its size. Fine for Yjs updates; attachments are planned for OPFS/files anyway.
- **Android 17 local network prompt:** the debug build asked for "nearby devices" permission before it could reach the development server. Release builds do not need it.
- **Not tested:** storage under memory pressure, very large databases (100k+ rows), schema upgrades (`version(2)`), and two app processes at once (widgets, share extension) writing the same database.

### New dependencies (apps/mobile only)

| Package | Why |
| --- | --- |
| `expo`, `expo-router`, `react-native`, `react`, `react-dom`, `expo-constants`, `expo-linking`, `expo-status-bar`, `expo-splash-screen`, `expo-system-ui`, `react-native-screens`, `react-native-safe-area-context` | Expo app, routing and native screens (scaffold) |
| `expo-font`, `@expo-google-fonts/plus-jakarta-sans`, `@expo-google-fonts/jetbrains-mono` | Bundled fonts (static weights 400–800 and mono 400/600) |
| `expo-sqlite` | SQLite on the phone (synchronous JSI API) |
| `expo-crypto` | `crypto.getRandomValues` for uuid on Hermes |
| `indexeddbshim`, `websql-configurable` | IndexedDB and WebSQL on top of SQLite |
| `dexie` | Same version as the web app |
| dev: `babel-preset-expo`, `@babel/plugin-transform-async-to-generator` | Custom Babel config (fix 1) |
| dev: `@types/react`, `typescript`, `vitest` | Same as other workspaces |

`indexeddbshim` declares `canvas`, `better-sqlite3` and `@node-static/node-static` as dependencies for its Node build. pnpm installs them but does not build them, and Metro never bundles them.
