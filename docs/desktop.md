# Desktop app (Tauri 2)

`apps/desktop` is a small Tauri 2 shell for macOS, Windows and Linux. Its window shows the live web app at `https://notes.muhammadbniu.com`. The shell adds the things a browser tab cannot do: a tray icon, a global quick-add shortcut, opening at login, native notifications, and closing to the tray so reminders keep firing.

How it is released and updated: `desktop-releasing.md`.

## Why the window loads the live site

Two options were compared (N-C1):

| | 1. Load the live site (chosen) | 2. Bundle the web app's build in the installer |
| --- | --- | --- |
| Offline after first sign-in | The web app's service worker and IndexedDB work inside the webview, exactly as in a browser. Checked on macOS (below) | Works, app files are on disk |
| Sign-in | Same origin as the API, so the existing cookie sign-in works unchanged | The page would run on `tauri://localhost`, a different origin from the API. Needs the API changes listed below |
| Maintenance | Every web deploy reaches desktop users at once. The shell changes rarely, so desktop releases are rare | Every web change needs a new desktop release, and old desktop versions keep talking to the newest API |
| Native features | The site reaches only the shell commands its capability names (`capabilities/site.json`) | Full access |

What option 2 would need in `apps/api`: CORS with credentials for `tauri://localhost` and `http://tauri.localhost` on `/api/*`; those origins in Better Auth `trustedOrigins`; and, because WebKit blocks third-party cookies from a custom scheme, token sign-in instead of cookies (Better Auth `bearer` plugin, the token kept in the OS keychain, a token on the WebSocket upgrade). That is a second auth path to keep secure. Option 1 needs none of it.

## How it works

- **Window.** Created in `src-tauri/src/lib.rs`, loading `site::site_url()` (production by default). Pages from the site's origin load in the window. Any other `http`, `https` or `mailto` link opens in the system browser. Other schemes are blocked (`site::classify`, with unit tests).
- **Bridge.** Before the site's own scripts run, the shell defines `window.personalDesktop` (`site::bridge_script`):
  - `personalDesktop.notify({ title, body?, tag?, url? })` returns a Promise and shows a native notification.
  - `personalDesktop.platform` is `"macos"`, `"windows"` or `"linux"`. `personalDesktop.version` is the shell version.
  The site may call only `notify`, `page_ready` and Tauri's `print` (`core:webview:allow-print`). Other plugin commands are refused (checked: calling `plugin:notification|notify` from the site gets "not allowed").
- **Printing (Export as PDF).** On macOS, WKWebView does nothing on `window.print()` by itself, so Tauri replaces `window.print` with a call to the shell, which opens the system print dialog (with Save as PDF). That call needs `core:webview:allow-print` in `capabilities/site.json`. Shell versions before this permission refuse it, and the web app then says to update the desktop app. On Windows and Linux `window.print()` works in the webview directly.
- **Offline page.** If the site has not loaded within 20 seconds (no network and nothing cached), the window shows `fallback/index.html`: "Can't reach Personal". It retries when the computer comes back online, every 30 seconds, and when you press Try again. Once the site has been opened, the service worker serves it offline and this page does not appear.
- **Tray.** Open Personal, Quick add, New note, Open at login (a checkbox, off by default), Check for updates…, Quit Personal. On macOS a click on the tray icon opens the menu. On Windows and Linux a click opens the window.
- **Close.** Closing the window hides it. The app keeps running in the tray, so the page's reminder timers keep firing. Quit from the tray (or Cmd+Q on macOS).
- **Quick add.** `Cmd+Shift+Space` (macOS) or `Ctrl+Shift+Space` (Windows, Linux), from any app, and the tray item. Both show the window and dispatch the web app's own event `personal:ui` with `{ type: "quick-add" }` (`apps/app/src/ui/shell/events.ts`). If another app already owns the shortcut, the shell logs it and carries on.
- **New note.** `Cmd+Option+N` (macOS) or `Ctrl+Alt+N` (Windows, Linux), from any app, and the tray item. Both show the window and dispatch `personal:ui` with `{ type: "new-note" }` (`NEW_NOTE_SCRIPT` in `site.rs`); the web app opens a blank note with the cursor in it.
- **Open at login.** Off until turned on from the tray (`tauri-plugin-autostart`: a LaunchAgent on macOS, the registry Run key on Windows, an XDG autostart entry on Linux). The login item starts the app with `--hidden`: the page loads in the background and the window stays closed.
- **Updates.** The shell checks for a newer version and shows its own small window (`fallback/update.html`), never the site. See `desktop-releasing.md`.
- **One copy.** Opening the app a second time brings back the running window (`tauri-plugin-single-instance`).

## Where the data lives

The webview keeps the site's IndexedDB, service worker cache and session cookie per app identifier, `com.muhammadbniu.personal`. **Never change the identifier.** A new identifier means an empty store: unsynced changes left in the old one would be stranded.

- macOS: `~/Library/WebKit/com.muhammadbniu.personal`, `~/Library/HTTPStorages/com.muhammadbniu.personal.binarycookies`, `~/Library/Caches/com.muhammadbniu.personal`
- Windows: `%LOCALAPPDATA%\com.muhammadbniu.personal\EBWebView`
- Linux: `~/.local/share/com.muhammadbniu.personal`

Updates replace only the program, never these folders. Logs are in `~/Library/Logs/com.muhammadbniu.personal` (macOS) or the platform's log folder.

## Platform webviews and offline use

- **macOS (WKWebView).** The service worker registers, takes control and fills its precache on a remote https origin. No app-bound domains (`WKAppBoundDomains`) were needed. Verified (below).
- **Windows (WebView2).** WebView2 is Chromium (Edge), with the same service worker, Cache Storage and IndexedDB support as Edge. Not tested on a Windows machine yet.
- **Linux (WebKitGTK).** Service workers have been on by default since WebKit [r251424 (Oct 2019, bug 200815)](https://bugs.webkit.org/show_bug.cgi?id=200815), so they are on in the WebKitGTK 4.1 versions Tauri 2 needs. Not tested on Linux yet.

## Hooks the web app needs (apps/app)

Done on 2026-11-28: items 1–3 are in the web app (`apps/app/src/lib/desktop.ts`, `reminders/scheduler.ts` with tests, `ui/settings/notifications-section.tsx`, `ui/reminders/notify-permission-host.tsx`, the comment in `ui/shell/events.ts`). Item 4 is still open.

The shell works today without changes to the web app, apart from notifications:

1. **Reminders as native notifications.** In WKWebView, `Notification.permission` stays `"default"` and Web Push is not available. In `apps/app/src/reminders/scheduler.ts`, `showSystemNotification` should use the bridge first:
   ```ts
   const desktop = (window as { personalDesktop?: { notify(n: { title: string; body?: string; tag?: string; url?: string }): Promise<void> } }).personalDesktop
   if (desktop) {
     await desktop.notify({ title, body, tag, url })
     return true
   }
   ```
   (`title`, `body`, `tag` and `url` are the values it already posts to the service worker.) While the window is hidden, `document.visibilityState` is `"hidden"`, so the existing check already routes to this path.
2. **Settings.** When `window.personalDesktop` exists, hide the Web Push opt-in (`apps/app/src/push/use-push.ts`) and the notify prompt, and say "Reminders show as notifications while Personal is running. Turn on Open at login in the tray menu to get them after a restart."
3. **Quick add contract.** Keep the `personal:ui` event name and `{ type: "quick-add" }` stable: the shell dispatches it (`apps/desktop/src-tauri/src/site.rs`, `QUICK_ADD_SCRIPT`). A comment in `events.ts` pointing to the shell would help.
4. **Optional.** Call `navigator.storage.persist()` after sign-in. On macOS it currently reports `false`.

No change to `apps/api` is needed.

## Commands

Need Rust (`rustup`) and, on Linux, the [Tauri system packages](https://v2.tauri.app/start/prerequisites/). These are not part of the root `pnpm build`, which Cloudflare runs.

- `pnpm --filter desktop desktop:dev`: run the shell against the live site
- `pnpm --filter desktop desktop:build`: build the installer for this computer (macOS: `.app` and `.dmg` in `apps/desktop/src-tauri/target/release/bundle/`)
- `pnpm --filter desktop desktop:test`: Rust unit tests (navigation rules, bridge, quick-add event, updater, changelog) and the release-script tests
- `pnpm --filter desktop desktop:lint`: `cargo clippy` with warnings as errors
- `pnpm --filter desktop bump 0.2.0`: set the desktop version everywhere (`desktop-releasing.md`)

### Testing against a local build

The live site has an account allowlist. To test sign-in and offline use locally:

1. Postgres on any port, `pnpm db:migrate`, and `apps/api/.dev.vars` with `APP_URL=http://localhost:4173` and `http://localhost:4173` in `DEV_TRUSTED_ORIGINS`.
2. `pnpm --filter app build`, then `vite preview` on port 4173 with `/api` proxied to `wrangler dev --local-upstream localhost:4173`.
3. Build the shell for it:
   `PERSONAL_SITE_URL=http://localhost:4173/ pnpm --filter desktop tauri build --debug --bundles app --config src-tauri/tauri.local.conf.json`
   This uses a separate identifier (`com.muhammadbniu.personal.local`), so it never touches real data.
4. Debug builds have a probe: run the binary with `PERSONAL_DESKTOP_PROBE=1` to log every 5 seconds what the page sees (service worker, caches, IndexedDB, signed in or not). `PERSONAL_DESKTOP_PROBE_SCRIPT=<file>` runs a script in the page once. `PERSONAL_DESKTOP_PROBE_LOGIN=on|off` makes the same calls as the tray's Open at login item. Release builds leave the probe out.

## Checked on macOS (2026-11-28, macOS 26, Apple Silicon)

- Live site: the window opened `https://notes.muhammadbniu.com`. The service worker registered and took control, the precache was created, and the bridge was present.
- Local build (sign-up with an allowed test account in the window):
  - The session was kept after quitting and restarting.
  - With the site and API stopped, a restart opened the app from the service worker cache, still signed in, with the tasks from IndexedDB on screen.
  - A task added while offline synced to Postgres once the servers were back.
- With no network and an empty store, the offline page appeared after 20 seconds and went back to the site by itself once the site was reachable.
- `personalDesktop.notify` showed a native macOS notification. A plugin command from the site was refused.
- The global shortcut (sent with System Events) showed the window and opened the quick-add sheet. Quick add from a script added a task.
- Open at login wrote `~/Library/LaunchAgents/<name>.plist` with `--hidden`, and turning it off removed it. Started with `--hidden`, the page loaded with the window closed.
- In a hidden window, a 60-second timer fired after 60.2 seconds and showed a notification. WebKit slows 1-second intervals in hidden pages (32 ticks in 60 s), which does not matter for minute-level reminders. Hours of idle were not tested.

Not checked yet: Windows, Linux, clicking the tray menu by hand, closing to the tray by hand, and a notification click opening the reminder (desktop notifications have no click action here: clicking one brings the app forward).
