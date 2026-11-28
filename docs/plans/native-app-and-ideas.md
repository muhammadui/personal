# Native app plan and the full list of ideas

Written 28 Nov 2026 for the owner. Two parts:

1. **Every idea**, including nice-to-haves, each marked so you can pick.
2. **The Flutter app**: how it works on phones, laptops and desktops, how it updates itself (as Shop POS does), what it costs, and in what order to build it.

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

## Part 2: the Flutter app

### My honest recommendation first

Flutter is a good choice for you, and it matches where Shop POS is heading (your Flutter + Rust speed test). Know the trade-off: **Flutter means every screen and the sync engine get built a second time**. The web app stays as it is, for browsers.

The alternative is Tauri 2, which Shop POS desktop already uses. It wraps the existing web app for phones and desktops, so almost nothing is rebuilt. But it feels less native on phones, and its phone support is younger.

I plan for Flutter because you asked for it, and because it's the better long-term app. If you'd rather have native apps sooner and cheaper, say "Tauri" and I'll rewrite this part.

### What the native app gives you that the web app can't

1. **Reminders that fire with no internet at all, phone locked.** The app hands every upcoming alert to the phone's own alarm system. They ring even if data has been off for days. This is the thing you said was critical. The web app can only do this while it is open.
2. Snooze and Done buttons right on the notification, on iPhone too.
3. Face ID / fingerprint to open locked notes.
4. Widgets, share-into-app, Siri/Assistant, global shortcut on desktop.
5. Real files on desktop, a tray icon, and start at login.
6. Handwriting with a stylus that feels right.

### Platforms

| Platform | How it's shipped | Updates |
|---|---|---|
| Android | Google Play, and a direct download (APK) | Play Store updates, plus Shorebird patches (below) |
| iPhone / iPad | App Store, TestFlight for testing | App Store updates, plus Shorebird patches |
| macOS | Download from your site (signed and notarised by Apple) | Self-updating, like Shop POS |
| Windows | Download from your site; optionally the Microsoft Store | Self-updating, like Shop POS |
| Linux | AppImage / .deb from your site | Self-updating (AppImage) or by package |
| Web | Stays the current React app at notes.muhammadbniu.com | Already updates itself |

### Over-the-air updates, as Shop POS does

- **Desktop (Windows, macOS, Linux):** the same pattern as Shop POS.
  - The app checks a small `latest.json` file on start and every 6 hours.
  - It shows "Update available" with three highlights, and buttons for **Download and install**, **Read all changes** and **Later**.
  - It installs only files signed with our private key. A tag push builds and publishes everything through GitHub Actions.
  - `docs/RELEASING.md` from Shop POS is copied almost word for word.
- **Phones:**
  - Two kinds of update:
    1. **Full updates** go through the stores. Apple usually reviews within a day.
    2. **Shorebird patches** fix Flutter (Dart) code over the air in minutes, with no store review. Apple and Google allow this. Shorebird has a free tier; I'll check its limits before we rely on it.
  - Patches can't change native parts: new permissions, new plugins, or the Rust core. Those need a full update.
- **What's new screen:** every platform shows the release notes once after updating, from one shared `CHANGELOG.md`, as Shop POS does.

### How it's built

```
apps/mobile          Flutter app: every screen, for phones and desktops
packages/core-rs     Rust core: sync engine, HLC, note documents (yrs), encryption
                     — called from Flutter through flutter_rust_bridge
apps/api             unchanged server, plus native push (APNs for Apple, FCM for Android)
packages/core        unchanged TypeScript core for the web app
```

- **Same server, same account, same data.** The Flutter app talks the same sync protocol, so your Mac browser, iPhone app and Windows laptop all stay in sync.
- **Note bodies:** the web app uses Yjs. The Rust library `yrs` comes from the Yjs project itself and reads and writes the same format, so a note edited in the browser and in the native app merges correctly.
- **Two sync engines must behave the same.** I'll protect that with shared test files: the same list of edits fed to the TypeScript engine and the Rust engine must give identical results. The 5,000-run convergence test runs across both.
- **Local storage:** SQLite on the device.
- **Locked notes:** the same Argon2id key and AES-GCM encryption, checked against the web app's output.
- **Design:** the same tokens (colours, spacing, fonts), turned into a Flutter theme from `docs/design/tokens.json`. Screens match the approved designs.

### The hardest part, said up front

**The note editor.** The web editor (TipTap) stores notes in a specific Yjs structure. No ready-made Flutter editor reads that structure. I'll build a bridge between a Flutter editor (likely `super_editor` or `appflowy_editor`) and that structure. It's the riskiest piece, so I'll build it **first** as a test, before any other screen. The same approach as your Shop POS speed test.

### Costs (this breaks the $0 rule in two places)

| Item | Cost | Needed for |
|---|---|---|
| Apple Developer Program | **$99 a year** | iPhone App Store, TestFlight, iPhone push, and a Mac app that opens without warnings. Without it there is no native iPhone app: the iPhone keeps using the web app. |
| Google Play | **$25 once** | Play Store. Without it, Android can still install the APK file directly. |
| Microsoft Store | Free for individuals | Optional |
| Windows code signing | Paid (optional) | Without it, Windows shows "Windows protected your PC" on first install, as Shop POS does today |
| Firebase Cloud Messaging (Android push) | Free | |
| Shorebird | Free tier | Phone patches |
| GitHub Actions builds | Free for public repos | All installers (macOS builds use free macOS runners) |

### Order of work

Each phase ends with something you can install and test.

| Phase | What | Gate to move on |
|---|---|---|
| N0 Proof | Rust core with yrs + sync. The Flutter editor test opens, edits and merges a real note made on the web. Speed check on an old Android phone and an old laptop. | A note edited offline in the browser and the test app merges with nothing lost |
| N1 Core app | Sign-in, Today, tasks, lists, notes (no handwriting), search, settings. Desktop and Android first. | You use it daily for a week on Android or desktop with the web app alongside |
| N2 Reminders native | Alarms handed to the phone (work offline), notification buttons, native push from the server | Every row of `docs/push-field-test.md` passes on the native app |
| N3 Updates and release | Signed desktop self-updater, store listings, Shorebird, What's new, release workflow | A tag push produces every installer, and an installed app updates itself |
| N4 iPhone | Same app on iPhone once the Apple account exists | TestFlight build passes the field test |
| N5 Native extras | Face ID locks, widgets, share-into-app, tray icon, global shortcut, handwriting | Per feature |

### Decisions I need from you

1. **Flutter or Tauri** for the native apps? My recommendation: Flutter, as you asked, if you're fine with the longer build.
2. **Apple Developer account ($99/year)?** Without it, no native iPhone app. Android and desktops can come first either way.
3. **Google Play ($25 once)**, or Android by direct download only?
4. Which **ideas from Part 1** do you want, and in what order? My suggestion for next, before the native app:
   - folders and tags on screen;
   - the daily backup;
   - the locked-note recovery key;
   - quiet hours;
   - passkeys.
