# Accounts and authentication

Sign-up and sign-in use email + password through self-hosted Better Auth running inside the Worker. One account works on every device; a device that has signed in once keeps working offline.

## Sign-up and sign-in
- Sign-up is limited to the emails in the `ALLOWED_EMAILS` secret (comma-separated). Anyone else gets "Sign-up is closed on this server." Others can self-host.
- Passwords: minimum 8 characters. The device stretches the password before sending it:
  `prehash = Argon2id(password, salt = SHA-256("personal:" + lowercase(email)), m = 19 MiB, t = 2, p = 1, 32 bytes)` → hex.
  The server stores `HMAC-SHA256(PASSWORD_PEPPER, randomSalt || prehash)` with its random salt. The real password never leaves the device, and the server's work fits in the 10 ms CPU budget.
- Changing the email changes the salt, so an email change requires re-entering the password (later).
- Email verification: 6-digit code by email (Better Auth email OTP). The app is usable before verification.
- Password reset: 6-digit code by email, valid 10 minutes. Resetting signs out all other devices.
- Google sign-in: later.
- Rate limits: Better Auth rate limiting stored in Postgres (not memory; Workers isolates don't share memory).
- On sign-up the server creates: the settings row (id = user id) and the Inbox list (id = uuidv5(userId + ":inbox")), both as normal synced records.

## Email
- Sent with Resend from `Personal <no-reply@notes.muhammadbniu.com>`.
- Plain transactional layout: the code, one line on what it is for and when it expires, an ignore line, the domain. Always with a text part. No emojis.
- In development (no `RESEND_API_KEY`), emails are printed to the console.

## Sessions
- Better Auth session cookie: HttpOnly, Secure, SameSite=Lax, same origin as the app. Expires after 60 days without use; renewed while in use.
- Settings → Devices lists sessions (device name, last seen); any session can be revoked remotely.
- The sync API, WebSocket and push endpoints all require a valid session.
- One exception: the calendar feed (`GET /api/calendar/<token>.ics`) has no session, because calendar apps cannot sign in. Its unguessable token is the credential (`security.md` "Calendar link"). Making, replacing and turning off the link need a session.

## Native apps (phone, and desktop if it bundles the app)
Native apps use the same accounts, allowlist, rate limits, email codes and Argon2id prehash as the web app. Only the way the session travels differs, because a native app has no browser cookie jar.
- Server: Better Auth's official Expo plugin (`@better-auth/expo`) in `apps/api/src/auth/auth.ts`.
- Phone: Better Auth's Expo client (`@better-auth/expo/client`) with `scheme: "personal"` and `storage: expo-secure-store`. It saves the session cookies from `Set-Cookie` in the phone's secure storage and sends them back in the `Cookie` header, with `expo-origin: personal://` instead of a browser `Origin`.
- The sync engine on the phone adds the same `Cookie` header (`authClient.getCookie()`) to its `/api/sync/*` and `/api/push/*` calls, and to the `/api/ws` socket (React Native's WebSocket takes headers).
- Server address (`apps/mobile/src/config/api-url.ts`): `EXPO_PUBLIC_API_URL` if set at bundle time; otherwise production in release builds, and the local API in development builds (`http://10.0.2.2:8787` from the Android emulator, `http://localhost:8787` from the iOS simulator).
- Phone sign-out, in order: unregister the push token (`/api/push/native/unregister`, skipped when there is none), sign out on the server, delete the local database, then compact its SQLite file so nothing of the account stays on the phone.
- Because the session still arrives as cookies, the server treats a phone exactly like a browser. The CPU-saving check in `apps/api/src/app.ts` (`cachedUserId`, the signed 5-minute `session_data` cookie) works for phones too, so a phone's sync calls cost no more CPU than the web app's.
- `trustedOrigins` is the app URL plus `personal://` only (plus local development origins). The plugin copies `expo-origin` into `origin` only when a request has no `Origin`, so a browser page cannot pose as the app. Better Auth refuses a request with cookies and no trusted origin.
- The plugin's `/expo-authorization-proxy` route (for social sign-in) is disabled: this server has no social sign-in, and the route would redirect to any https address.
- Better Auth's bearer plugin was not used: the token arrives in `Authorization`, so the cookie-cache check could not see it and every sync call would build Better Auth and read the session from Postgres (several ms of CPU on a cold isolate, against the free plan's 10 ms).
- Desktop: if the Tauri app loads the live site, it uses normal cookies. If it bundles the app (N-C1), it uses the same header method as the phone; any new origin (for example `tauri://localhost`) is added to `trustedOrigins` in that task, not before.

## Offline behaviour
- First sign-in on a device and account creation need the network.
- After that the app opens straight into local data with no session check; writes queue in the outbox.
- If the session has expired, sync pauses and the app asks the user to sign in again; the outbox is kept and pushed after sign-in.
- Sign-out warns if the outbox has unsynced changes, then wipes the local database for that account.
- Several accounts on one device each get their own local database (`personal-<userId>`); data never mixes.
