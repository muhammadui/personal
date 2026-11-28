# @personal/client

The data layer every Personal app shares: the local database, the outbox, the sync engine, note bodies (Yjs), locked notes, version history, search, export, reminder maths and the password prehash. The web app uses it today; the phone app will use the same code.

It has no React and no browser-only code. Anything that differs between a browser and a phone is passed in as a small adapter, listed below.

## Entry points
- `@personal/client` — everything apps use.
- `@personal/client/browser` — the browser adapters, for the web app.
- `@personal/client/testing` — `FakeSyncServer`, an in-memory `/api/sync/*` for tests.

## Screen helpers
Both apps build their screens from the same selectors and actions, so a phone and a browser show and do the same thing:
- `src/data/screen-queries.ts` — what whole screens read: `todayOverview`, `listsWithCounts`, `foldersWithCounts`, `tagsWithCounts`, `reminderTargets`, `unsyncedIds`, `standaloneReminders`, `trashItems`.
- `src/data/screen-actions.ts` — multi-step changes: `quickAddTask` (with the natural-language parser), `quickAddNote`, `saveTaskDue`, `setTaskRepeat`, `moveTaskToToday`, `deleteTask`, `restoreTrashItem`.
- `src/view/` — pure label and picker logic: dates and times (`format.ts`, `local-date.ts`), repeat options, the due picker's presets and summary, reminder offsets, the standalone reminder draft and its rules, search highlighting.

## Adapters

### Database
`new PersonalDb(userId, database)`, `openUserStore(userId, database)` and `deleteLocalData(userId, database)` take `{ indexedDB, IDBKeyRange }`.
- Browser: leave it out (or pass `browserDatabase`) to use the browser's IndexedDB.
- Phone: pass an IndexedDB implementation backed by SQLite.
- Tests: `fake-indexeddb`.

### Network
`new SyncEngine(store, options)`:
- `fetch` — defaults to the global `fetch`.
- `baseUrl` — the API origin, such as `https://notes.muhammadbniu.com`. Empty (the default) means same origin.
- `credentials` — cookie mode, default `"same-origin"`.
- `headers()` — extra headers for every call, such as a bearer token. Called before each request.
- `socketOrigin` — where the WebSocket for pokes connects, such as `wss://notes.muhammadbniu.com`. By default it comes from an absolute `baseUrl`; with a same-origin `baseUrl` there is no socket unless you set it. `null` turns pokes off, and the engine polls every 30 seconds instead.
- `openSocket(url)` — WebSocket factory. Defaults to `new WebSocket(url)`. Return `null` for no socket.

The web app passes `socketOrigin: browserSocketOrigin()` and nothing else, so it keeps same-origin cookies.

### Environment
`SyncEngine` options `environment` and `timers`:
- `environment` has `isOnline()`, `onOnline`, `onOffline`, `onForeground` (app shown or window focused) and `onBackground` (app hidden). Each `on…` returns an unsubscribe function. The default, `staticEnvironment`, is always online and never fires.
- `timers` has `setTimeout`, `clearTimeout`, `setInterval` and `clearInterval`. The default uses the standard functions.
- The browser version is `browserEnvironment` (window `online`/`offline`/`focus`, document `visibilitychange`).

The same environment is used by `startMaintenance(store, engine, environment)` (the "changes waiting" notice and the local purge) and by `forgetUnlockedKeysWhenHidden(environment)`, which the app calls once at start-up so unlocked notes lock again when the app is hidden.

### Argon2id
Locked-note keys and the password prehash use Argon2id. The default runs `hash-wasm` (WebAssembly), which works in browsers and Node. A platform without WebAssembly calls `setArgon2id(nativeImplementation)` once at start-up. It must return the same bytes for the same inputs; `password.test.ts` has a fixed value to check against.

### Also needed from the platform
These are standard on the web and in Node; a phone needs a polyfill:
- `crypto.getRandomValues` and `crypto.subtle` (AES-GCM, SHA-256);
- `TextEncoder` and `TextDecoder`.

## Rules
- Browser globals (`window`, `document`, `navigator`, `localStorage`, `location` and similar) are allowed only in `src/browser.ts`. ESLint enforces this.
- No `react` or `react-dom` imports. React hooks over this package live in the app.
- Tests run in Node, not a browser, to prove the point. Only `browser.test.ts` uses jsdom.
