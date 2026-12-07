# Phase N — Native apps

The owner approved building all of this on 2026-11-28 ("I give you the go ahead to build all of it").
- **Choice:** React Native (Expo) on phones, Tauri on desktops, and the web app unchanged. See `docs/plans/native-app-and-ideas.md` and `docs/decisions.md`.
- **Rules:** every rule in `CLAUDE.md` still applies, including all 9 non-negotiable rules.

Tick a box only when every "Done when" item holds and `pnpm typecheck && pnpm lint && pnpm test` pass.

## Principles
- **One data layer.** Phones run the same sync engine, store, actions and merge rules as the web app, from shared code. They never use a second implementation.
- **The server stays the same for everyone.** Native apps use the same `/api/sync/*` protocol and the same Better Auth accounts.
- **Native only where the web can't do it:** alarms the phone fires offline, notification actions, push tokens, Face ID, widgets, share sheet, tray and global shortcut.
- **Updates as in Shop POS:**
  - desktop installers are signed and checked against a `latest.json`;
  - phones get over-the-air bundles with automatic rollback, self-hosted;
  - native changes go through the stores.

## Track A — shared client core (phones reuse the web data layer)
- [ ] **N-A1 Storage spike: Dexie on React Native**
  Prove whether the existing Dexie code (`apps/app/src/data`, `apps/app/src/sync`) runs unchanged on React Native. Candidate: an IndexedDB implementation backed by SQLite (indexeddbshim over a WebSQL-compatible SQLite module). Measure on the Android emulator and the iOS simulator:
  - transactions (record + outbox in one transaction; a failed write leaves neither);
  - `Uint8Array` storage;
  - reads and writes per second with 5,000 records;
  - reopen after killing the app.

  Done when: a written report in `docs/plans/storage-spike.md` says "adopt" or "fall back to a storage port", with numbers.
- [x] **N-A2 Move the data layer to `packages/client`**
  Move store, engine, actions, queries, note docs, note lock/crypto and search out of `apps/app` into a package both apps import. Platform-specific parts become small injected adapters:
  - database factory;
  - `fetch` and auth headers;
  - online/visibility events;
  - Argon2id.

  Done when: the web app behaves the same, every existing test passes from its new home, and nothing in `packages/client` imports React DOM or browser-only globals without an adapter.

## Track B — phone app (`apps/mobile`, Expo)
- [ ] **N-B1 Scaffold:**
  - Expo (development build, not Expo Go);
  - TypeScript strict and the workspace lint;
  - Expo Router;
  - theme generated from `docs/design/tokens.json`;
  - fonts bundled (Plus Jakarta Sans, JetBrains Mono);
  - Android and iOS builds run on the emulator and simulator.
- [x] **N-B2 Sign-in and sync:** sign-up, sign-in and the email codes, using the same device-side Argon2id prehash. Session stored in the phone's secure storage. Sync runs through the shared engine.
- [x] **N-B3 Screens:** Today, Upcoming, Lists, task sheet, quick add, Notes list, Search, Settings, Reminders, Trash. Match `docs/design/screens/` adapted to native components.
  - Built on the shared selectors and actions in `packages/client` (screen-queries, screen-actions, view helpers); opening a note shows "Editor coming next" until N-B4. Checked on the Android emulator (Pixel_10_Pro AVD, light and dark).
- [x] **N-B4 Note editor:**
  - the existing TipTap + Yjs editor inside a native WebView;
  - the Y.Doc lives in the shared store, and updates cross the bridge as bytes;
  - locked notes unlock with PIN, then with Face ID / fingerprint (N-B7).
  - Done (2026-12-07): the editor page is bundled into the app (no network, no storage); native formatting and table bar, title, pin, tags, move to folder, note reminder, Trash; reminder taps open their task or note; notebooks still say "Update the app". Checked on the Android emulator (Pixel_7a AVD): a line typed with no route to the server merged with a web edit of the same note on both devices, and a locked note opened with its PIN (wrong PIN refused) with no plaintext on the server; light and dark. Not built yet: Draw/Photo/Voice, and lock or remove lock on the phone (do these on the web). Not yet tried on the iOS simulator.
  - Notebooks and whiteboards open on the phone since 7 Dec 2026 (R1-2..R1-8 in `phase-notes.md`). Fixed then: on a fresh install the app bounced between "/" and the guarded Today screen for ever and never showed sign-in; signed out, "/" now goes to an unguarded `welcome` screen under (app).
- [x] **N-B5 Native reminders:**
  - every upcoming alert (`upcomingAlerts` from the shared code) is handed to the OS as a scheduled local notification;
  - rescheduled after every sync;
  - Done and Snooze buttons on the notification;
  - fires with data off and the phone locked.
  - Done (2026-11-28): checked on the Android emulator (docs/push-field-test.md rows 12 and 13). Real push needs `google-services.json` and the APNs entitlement (docs/reminders.md "What the owner adds later"). Not yet tried on the iOS simulator.
- [ ] **N-B6 Over-the-air updates:**
  - expo-updates with a self-hosted update server on Cloudflare (free);
  - signed bundles;
  - roll back automatically if a bundle crashes on start;
  - "What's new" from `CHANGELOG.md`.
- [ ] **N-B7 Native extras:** Face ID / fingerprint locks, share-into-app, home-screen widgets (today's tasks), app shortcuts.
  - Android "New note" shortcut done with R0-6 (7 Dec 2026); still to do: the iOS shortcut (native code or an app-shortcuts library, owner's OK) and the widget. Templates on an empty note are on the phone since R0-7.

## Track C — desktop app (`apps/desktop`, Tauri 2)
- [x] **N-C1 Shell:** the app in a native window for Windows, macOS and Linux.
  - It works offline after first sign-in, and sign-in cookies work.
  - The spike decides between loading the live site (UI updates with every web deploy) and bundling the build (needs cross-origin auth).
  - Done when: a macOS build opens, signs in, works with Wi-Fi off after a restart.
- [x] **N-C2 Native extras:** tray icon with today's tasks, global shortcut for quick add, start at login, native notifications.
- [x] **N-C3 Self-updater as in Shop POS:**
  - signed `latest.json`;
  - "Update available" with three highlights, **Download and install**, **Read all changes** and **Later**;
  - a release workflow on a tag push builds macOS, Windows and Linux installers and publishes them.
  - `docs/desktop-releasing.md` explains it in plain English.
  - Before the first release the owner creates the signing key, the releases repo and three secrets (`docs/desktop-releasing.md`, "One-time setup"); the workflow refuses to run until then.

## Track D — server support for native apps (`apps/api`)
- [x] **N-D1 Native sign-in:** Better Auth works for the native apps (no browser cookies). Same accounts, same rate limits, same allowlist.
- [x] **N-D2 Native push:**
  - devices register an APNs or FCM token;
  - `UserHub` sends reminder alerts to native tokens beside Web Push, de-duplicated by alert key;
  - dead tokens are pruned;
  - senders are written with WebCrypto (APNs JWT ES256, FCM HTTP v1 OAuth RS256), so the free plan's CPU limit holds.

## Gates
- **Gate N1:**
  - the owner installs the Android app;
  - edits made offline on phone and web both survive;
  - a reminder fires with data off and the phone locked;
  - every row of `docs/push-field-test.md` passes on the native app.
- **Gate N2:** an installed desktop app and an installed phone app each update themselves after a release.
