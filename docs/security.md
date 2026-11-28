# Security and privacy

- Tenant isolation: every query scoped by `user_id`, enforced by Postgres row-level security.
- Transport: HTTPS and WSS only; HSTS on the web app.
- At rest: provider encryption for Postgres and object storage; attachments served only via short-lived signed URLs.
- Locked notes: a 4–8 digit PIN (the owner picks 4, 6 or 8 when locking; the length is not stored, so unlocking ends with an OK key) → key on device (Argon2id 64 MiB, 3 passes, per-note salt) → AES-256-GCM over every Yjs update before it is stored or synced (`packages/client/src/sync/note-crypto.ts`, `note-lock.ts`). Locking replaces the note's whole history, locally and on the server, with one encrypted snapshot, so no plaintext stays on the server; older version snapshots are blanked and trashed in one write each; `plain_text` is emptied so search and lists never see the content. The key is held in memory only while the note is open and is forgotten when the app is hidden. Forgotten PIN = unrecoverable note; the lock screen says so. Recovery key: later. Known limit: other devices keep their own earlier plaintext copy in local storage until the note is next opened there.
- App lock (optional): PIN or OS biometrics to open the desktop app; re-lock after a timeout.
- Web hardening: strict Content Security Policy; no third-party scripts in the app; sanitise HTML on paste and import.
- Account controls: export everything as ZIP (Markdown, JSON, original attachments); account deletion removes server data within 30 days.
- Privacy: no ads; no selling or sharing of content; analytics limited to anonymous, opt-in crash and performance data.
- Nigeria Data Protection Act 2023: privacy notice, lawful basis, access and deletion requests handled, before public sign-up opens.
- Push: Web Push subscriptions and native push tokens (APNs, FCM) live only in the user's `UserHub` storage and are deleted with the account. Web Push payloads are end-to-end encrypted to the browser; native pushes are not, so Apple or Google can read a reminder's title and details on the way to the phone (the same as any app using APNs or FCM). The short-lived APNs provider token and FCM access token are cached in the same storage; the APNs key and the Firebase service account stay in Worker secrets.
- Secrets: never committed. `.env.example` lists every variable; real values live in the host's secret store.
