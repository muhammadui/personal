# Native app plan and the full list of ideas

Written 28 Nov 2026 for the owner. Two parts:

1. **Every idea**, including nice-to-haves, each marked so you can pick.
2. **The native apps**: how they work on phones, laptops and desktops, how it updates itself (as Shop POS does), what it costs, and in what order to build it.

Nothing in this file is built yet, except where it says **Doing now**.

Key for the tables:
- **Priority:**
  - **Must:** fixes a risk or something you asked for.
  - **Rec.:** recommended.
  - **Nice:** nice to have.
- **Size:**
  - **S:** under a day.
  - **M:** a few days.
  - **L:** a week or more.

---

## Part 1: every idea

### Doing now (you said "do everything")

| What | Why |
|---|---|
| **Cut server time below Cloudflare's free limit** (10 ms per request) | Database requests take 11–26 ms today. Cloudflare tolerates it for now, but can start refusing requests. |
| **Google Calendar link, one way** | Your reminders and due tasks appear in Google Calendar, Apple Calendar or Outlook. You add one private link once. |

### Reminders and notifications

| Idea | Priority | Size | Notes |
|---|---|---|---|
| Quiet hours (no sound at night, except reminders you mark "important") | Rec. | M | Already in the Phase 2 plan |
| Snooze straight from the notification ("10 min", "1 hour" buttons) | Rec. | S | Works on Android and desktop. iPhone web shows no buttons; the native app will. |
| "Remind me when I arrive / leave" (location) | Nice | L | Native app only. Uses more battery. |
| Daily summary at a time you choose ("3 tasks today, 1 overdue") | Rec. | S | |
| Reminder sound choice and loud/alarm-style reminders | Nice | M | Native app only (iPhone critical alerts need Apple's permission) |
| Reminder history: what fired, when, and what you tapped | Nice | S | |
| Repeat rules like "every weekday", "last Friday of the month" | Rec. | M | |
| Natural language in quick add for reminders ("remind me in 20 min", "every Monday 8am") | Rec. | S | Partly there for tasks |

### Notes

| Idea | Priority | Size | Notes |
|---|---|---|---|
| Folders and tags in the interface (the data already supports them) | Must | M | In the Phase 1 plan, not yet on screen |
| Images and attachments | Rec. | L | Phase 2. Needs free storage (Cloudflare R2 has a free tier). |
| Voice notes, with optional text from speech | Nice | L | Phase 2 |
| Handwriting / drawing (Samsung Notes style) | Nice | L | Phase 2. Much better in the native app (stylus). |
| Tables, highlights, text colour | Nice | M | |
| Links between notes (`[[note name]]`) with backlinks | Nice | M | |
| Note templates (meeting, journal, shopping) | Nice | S | |
| Checklist item → task, with one tap | Rec. | S | Phase 2 plan |
| Export as PDF; print | Rec. | S | |
| Import from Samsung Notes, Google Keep, Apple Notes (via files) | Nice | M | Helps move years of notes in |
| Recovery key for locked notes (a printed code that opens them if the PIN is forgotten) | Rec. | M | In the risk list. Today a forgotten PIN means the note is gone. |
| Lock with Face ID / fingerprint instead of typing the PIN | Rec. | M | Native app (on the web it needs passkeys) |

### Tasks

| Idea | Priority | Size | Notes |
|---|---|---|---|
| Drag to reorder tasks and move between lists | Rec. | M | |
| Task notes with rich text | Nice | S | |
| "Someday" list and a weekly review screen | Nice | S | |
| Time estimates and a simple "plan my day" view | Nice | M | |
| Habits (daily streaks) | Nice | M | |

### Finding things

| Idea | Priority | Size | Notes |
|---|---|---|---|
| Search inside locked notes after unlocking | Nice | S | |
| Saved searches / smart lists ("flagged and due this week") | Nice | M | |
| Search filters (type, date, list, tag) | Rec. | S | |

### Data safety

| Idea | Priority | Size | Notes |
|---|---|---|---|
| Automatic daily backup of the database you can restore yourself | Must | M | Neon free keeps a short history only. A nightly export to Cloudflare R2 (free tier) protects against mistakes and bugs. |
| Automatic backup of the server secrets checklist | Must | S | Losing `PASSWORD_PEPPER` locks everyone out. This is a reminder to you, not code. |
| "Unsynced changes" warning before sign-out | Rec. | S | |
| End-to-end encryption for **all** notes, not just locked ones | Nice | L | Big change. The server would then never see any note. The cost: no server-side calendar feed for note titles. |

### Security

| Idea | Priority | Size | Notes |
|---|---|---|---|
| Passkeys (Face ID / fingerprint sign-in, no password) | Rec. | M | Better Auth supports them |
| Two-step sign-in (authenticator app) | Rec. | S | |
| Email alert on sign-in from a new device | Rec. | S | |
| Content Security Policy and security headers review | Must | S | |
| Error reporting with no personal data (so I see crashes you don't report) | Rec. | S | Sentry's free plan or a self-made log. Needs your OK because it sends data out. |

### Design and comfort

| Idea | Priority | Size | Notes |
|---|---|---|---|
| Swipe actions on lists (complete, delete, snooze) | Rec. | M | |
| Drag-down to close sheets | Nice | S | Listed as a difference from the design kit |
| Larger text and screen reader checks | Rec. | S | |
| Hausa interface language | Nice | M | Open question in the roadmap |
| Widgets (today's tasks, quick note) | Rec. | M | Native app only |
| Share into the app from other apps (text, links, photos) | Rec. | M | Native app (on the web, Android only) |
| Siri / Google Assistant / Shortcuts ("add task …") | Nice | M | Native app only |
| Desktop: global shortcut to open quick add from anywhere | Rec. | S | Native desktop only |
| Desktop: menu-bar / tray icon with today's tasks | Nice | M | Native desktop only |

### Running it for $0

| Idea | Priority | Size | Notes |
|---|---|---|---|
| Move Personal to its own Cloudflare account | Rec. | S | Free limits are shared with your other projects today |
| Usage page for you (requests per day, database hours) so we see limits coming | Nice | S | |
| Uptime check that emails you if the site goes down | Rec. | S | Free services exist; needs your OK |
| Release notes inside the app ("What's new"), like Shop POS | Rec. | S | Needed anyway for the native app |

### Calendar (your question)

| Idea | Priority | Size | Notes |
|---|---|---|---|
| One-way calendar link (subscribe once in Google Calendar) | Must | M | **Doing now.** Google refreshes subscribed calendars every few hours, not instantly. |
| Full two-way Google Calendar sync | Nice | L | Needs Google's approval for the app, plus a server that checks Google regularly, which is hard to keep at $0. Not recommended yet. |
| Show your calendar's events inside Today (read only) | Nice | M | Native app can read the phone's calendar directly, with no Google setup |

---

## Part 2: the native apps

### The choice (decided 28 Nov 2026, after a trade-off review with the owner)

- **Phones (Android, iPhone, iPad): React Native with Expo.** Real native screens, sharing the web app's data layer (`packages/client`): the same sync engine, store, merge rules and tests.
- **Desktops (Windows, macOS, Linux): Tauri.** Shop POS desktop already uses it. The desktop shows the web app, which is designed for large screens.
- **Web:** unchanged.

| | React Native (chosen for phones) | Flutter | Capacitor (wrap the web app) |
|---|---|---|---|
| Feel on phones | Native | Native | Web page in a frame; weaker on cheaper Android phones |
| Sync engine (must never lose data) | **The same tested code as the web** | A second engine in Dart that must match forever | The same code |
| Note editor | The existing editor inside the native app | No Flutter editor reads our note format | Works as today |
| New features | Logic once, phone screens once more | Everything twice, in two languages | Once |
| Over-the-air updates | Expo Updates, self-hosted for free | Shorebird, small Dart fixes only | Self-hosted |

**Why:**
- Lost data is what ruins an app like this, and React Native is the only native option that keeps one sync engine.
- Flutter would only be right if the web app were dropped. It isn't: the web app is the desktop view.

The native parts you asked for still come with it, through small native plugins:
- reminders that ring offline;
- notification buttons;
- Face ID / fingerprint;
- share-into-app;
- widgets;
- tray icon and global shortcut on desktop.

### What the native apps give you that the web app can't

1. **Reminders that fire with no internet at all, phone locked.** The app hands every upcoming alert to the phone's own alarm system, so they ring even if data has been off for days. This is the thing you said was critical. The web app can only do this while it is open.
2. Snooze and Done buttons right on the notification, on iPhone too.
3. Face ID / fingerprint to open locked notes.
4. Widgets (built natively, small), share-into-app, and Siri / Assistant shortcuts.
5. On desktop: a tray icon, a global shortcut for quick add, start at login, and real files.

### Platforms

| Platform | Shell | How it's shipped | Updates |
|---|---|---|---|
| Android | React Native | Google Play, and a direct download (APK) | Over the air for app changes; Play Store for native changes |
| iPhone / iPad | React Native | App Store, TestFlight for testing | Over the air for app changes; App Store for native changes |
| macOS | Tauri | Download from your site, signed and notarised by Apple | Self-updating, like Shop POS |
| Windows | Tauri | Download from your site | Self-updating, like Shop POS |
| Linux | Tauri | AppImage / .deb from your site | Self-updating (AppImage) |
| Web | none | notes.muhammadbniu.com, as today | Already updates itself |

### Over-the-air updates, as Shop POS does

- **Desktop:** the Shop POS pattern, copied.
  - The app checks a small signed `latest.json` on start and every 6 hours.
  - It shows "Update available" with three highlights, and buttons for **Download and install**, **Read all changes** and **Later**.
  - It installs only files signed with our private key. A tag push builds and publishes everything through GitHub Actions.
  - `docs/RELEASING.md` from Shop POS is reused almost word for word.
- **Phones:**
  - **App changes (screens and logic)** go out over the air. The app downloads the new version in the background and switches to it on the next open. The bundles are hosted for free on our own Cloudflare account, so there's no extra service to pay for.
  - Apple and Google allow this for apps like ours, as long as the app's purpose doesn't change.
  - **Native changes** (a new permission or a new plugin) go through the stores. That will be rare.
  - **Safety:** if a new bundle fails to start, the app goes back to the previous one by itself.
- **What's new screen:** every platform shows the release notes once after updating, from one shared `CHANGELOG.md`, as Shop POS does.

### How it's built

```
packages/client shared data layer: store, sync engine, notes, locked notes, reminders
apps/app        the web app (also shown inside the desktop app)
apps/mobile     React Native (Expo) app for Android and iPhone, using packages/client
apps/desktop    Tauri shell for Windows, macOS, Linux + updater
apps/api        unchanged server, plus native push (APNs for Apple, FCM for Android)
```

- **Same server, same account, same data,** and the same sync code everywhere.
- **Native reminders** use the same alert schedule the server and web app already share (`packages/core/src/alerts.ts`). Every device rings for the same alerts, and Done on one device clears the others.
- **Local storage:** on phones, the app's data is kept in the app's own storage, which the phone does not clear the way browsers can. That's one more reason to use the native app on iPhone.

### Costs (this breaks the $0 rule in two places)

| Item | Cost | Needed for |
|---|---|---|
| Apple Developer Program | **$99 a year** | iPhone App Store, TestFlight, iPhone push, and a Mac app that opens without warnings. Without it there is no native iPhone app: the iPhone keeps using the web app. |
| Google Play | **$25 once** | Play Store. Without it, Android can still install the APK file directly. |
| Microsoft Store | Free for individuals | Optional |
| Windows code signing | Paid (optional) | Without it, Windows shows "Windows protected your PC" on first install, as Shop POS does today |
| Firebase Cloud Messaging (Android push) | Free | |
| Phone over-the-air updates | Free (self-hosted on Cloudflare) | |
| GitHub Actions builds | Free for public repos | All installers |

### Order of work

Each phase ends with something you can install and test.

| Phase | What | Gate to move on |
|---|---|---|
| N0 Android first | React Native app for Android, sign-in, everything working as on the web, data in app storage | Installs on your Android phone (or an emulator), syncs with the web app |
| N1 Native reminders | Alerts handed to the phone (work offline), notification buttons, native push from the server | Every row of `docs/push-field-test.md` passes on Android |
| N2 Desktop | Tauri shell for Windows, macOS and Linux, signed self-updater, tray icon, global shortcut | An installed desktop app updates itself after a tag push |
| N3 Phone updates and release | Over-the-air updates with automatic rollback, What's new, store listing, release workflow | A change reaches an installed phone without a store update |
| N4 iPhone | Same shell on iPhone once the Apple account exists | TestFlight build passes the field test |
| N5 Native extras | Face ID locks, widgets, share-into-app, Siri / Assistant shortcuts | Per feature |

### Decisions I need from you

1. **Apple Developer account ($99/year)?** Without it, no native iPhone app. Android and desktops can come first either way.
2. **Google Play ($25 once)**, or Android by direct download only?
3. Which **ideas from Part 1** do you want, and in what order? My suggestion for next, before the native app:
   - folders and tags on screen;
   - the daily backup;
   - the locked-note recovery key;
   - quiet hours;
   - passkeys.
