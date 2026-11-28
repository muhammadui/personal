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

---

## Part 3: what we can learn from Goodnotes

The owner liked goodnotes.com (28 Nov 2026). I read 17 of its pages and listed every feature it advertises. Below is what fits Personal, how we'd build it for $0, and what we deliberately leave out.

Goodnotes is built around **handwriting on a tablet**. Personal today is built around **typed notes, tasks and reminders**. Adding handwriting is the biggest step: it's the Phase 2 "rich notes" work already in the roadmap, done the Goodnotes way.

### The big idea: handwritten notebooks

| Feature (Goodnotes) | How we'd do it | Priority | Size |
|---|---|---|---|
| **Handwritten notebooks with pages** (pen, highlighter, eraser, colours, thickness) | A new note kind, "notebook": pages of ink strokes. Strokes are stored in the note's Yjs document, so ink from two offline devices merges like text does today, and it syncs, locks and goes to Trash like any note. Drawn with `perfect-freehand` on the web and Skia in the phone app. | Must (if you want handwriting) | L |
| **Apple Pencil / S Pen / Windows pen** with pressure and palm rejection | Pressure from the pen on every platform; finger touches ignored while a pen is in use | Must | M |
| **Paper styles:** blank, lined, grid, dotted, Cornell, planner pages | Built-in page backgrounds, chosen per notebook or per page | Rec. | S |
| **Lasso:** select ink to move, resize, recolour, copy | Selection tool on the ink layer | Rec. | M |
| **Scribble to erase, circle to select** (gestures) | Gesture detection on strokes | Nice | M |
| **Shape tidy-up:** a rough circle, line or box becomes a clean one | Simple shape fitting in our own code, no service needed | Rec. | S |
| **Ruler / straight lines** | Hold the pen still at the end of a stroke to straighten it | Nice | S |
| **Bookmarks and page thumbnails** | Page strip with bookmark flags | Rec. | S |
| **Covers and coloured tabs for notebooks** | Cover colours from our design tokens | Nice | S |
| **Mix typing and handwriting** | Text boxes on a page, and typed notes that can embed a drawing | Rec. | M |
| **Stickers and images on pages** | Images placed on the page (needs file storage, Phase 2) | Nice | M |

### Finding handwriting (search and recognition)

| Feature | How we'd do it, $0 | Priority | Size |
|---|---|---|---|
| **Search your handwriting** | The phone recognises handwriting **on the device**: Google's free ML Kit Digital Ink on Android, Apple's Vision on iPhone and iPad. The recognised text is saved with the note and synced, so search works everywhere, the web included. No server, no cost, nothing leaves the device. | Rec. | M |
| **Convert handwriting to typed text** | The same recognition, with a "Convert" button on a selection | Rec. | S |
| **Locked notebooks** | Ink is encrypted like locked notes today. Recognition runs only after unlocking. | Must | S |

### PDFs and documents

| Feature | How we'd do it | Priority | Size |
|---|---|---|---|
| **Import a PDF and write on it** (highlight, notes in the margin, sign) | PDF pages become the notebook's page backgrounds (pdf.js on the web, native PDF view on phones); ink on top as above | Rec. | L |
| **Import photos as pages** | Same, with images | Rec. | S (after PDFs) |
| **Export with your ink** (PDF, with no watermark) | Render pages plus ink to PDF on the device | Rec. | M |

All of these need **file storage**, the Phase 2 attachments work. Cloudflare R2 has a free tier (10 GB); setting it up needs your OK, because it's a new service on your account.

### Audio

| Feature | How we'd do it | Priority | Size |
|---|---|---|---|
| **Record audio while you write, then tap the ink to hear that moment** | Record on the device; each stroke stores the recording time; playback jumps to it | Nice | M |
| **Transcribe the recording** | On the phone: the system's own speech recognition, free and on the device. On the web: Cloudflare Workers AI's speech model, within its free daily allowance. | Nice | M |
| **Playback speed, skip silences** | Standard player controls | Nice | S |

### AI helpers (optional, private)

Goodnotes charges for these. We can run them on **Cloudflare Workers AI's free daily allowance**, with a daily cap so it stays $0. I'll check the exact allowance before building.
- **Opt-in only.**
- **Locked notes are never sent.**
- **Nothing is used for training.**

| Feature | Priority | Size |
|---|---|---|
| **Ask your notes** ("when is the electricity bill due?") | Nice | M |
| **Summarise a long note or a recording** | Nice | S |
| **Quiz or flashcards from a note** (study) | Nice | M |
| **Turn a messy note into tasks:** pick out action items and add them to a list | Rec. | S |

### Meetings and calendar

| Feature | How we'd do it | Priority | Size |
|---|---|---|---|
| **A note for each meeting,** with title, time and attendees filled in | The phone app reads the phone's calendar directly (with your permission; no Google setup). A "Meeting note" button sits on Today next to upcoming events. | Rec. | S |
| **Action items become tasks with reminders** | Ties into the AI helper above, or a checklist → task button | Rec. | S |

### Everyday comfort

| Feature | How we'd do it | Priority | Size |
|---|---|---|---|
| **Quick note:** one tap opens a new blank note, file it later | A home-screen widget and app shortcut on phones, the global shortcut on desktop (Cmd+Shift+Space already opens quick add) | Rec. | S |
| **Presentation mode:** show a note or notebook full screen | Full-screen page view with swipe between pages | Nice | S |
| **Infinite whiteboard** for mind maps and diagrams | A notebook with one endless page; same ink engine | Nice | M |
| **Templates:** planner, weekly review, meeting, journal | Built-in templates (typed and paper) | Rec. | S |
| **Share a read-only link to one note** | Later: shared notes are Phase 3, because they change the privacy model | Later | L |

### What we deliberately leave out
- **Marketplace, paid tiers, watermarks:** Personal is free and open source.
- **Teams, SSO, admin console, classroom tools:** built for companies and schools, not a personal app.
- **Real-time co-editing with other people:** our notes already merge between your own devices. Sharing with others is Phase 3.
- **Image generation:** costs money, little use here.

### Suggested order
Each step works on its own.
1. **Notebooks with ink** (pages, pens, paper styles, pressure, palm rejection), on web, phone and desktop. It syncs, merges, locks and goes to Trash like any note.
2. **Handwriting search** (recognition on the phone) and shape tidy-up.
3. **Lasso, bookmarks, page thumbnails, covers, templates, quick note widget.**
4. **PDF and photo import with annotation, and PDF export** (needs file storage).
5. **Audio with tap-to-replay, then transcription.**
6. **AI helpers** (opt-in, capped at the free allowance) and meeting notes from the phone's calendar.

### Things I'll ask before building
- **Notebooks change the data model:** a new note kind with pages. I'll write that plan and get your OK first.
- **File storage on Cloudflare R2** is a new free service on your account.
- **AI helpers send note text to Cloudflare's AI service.** It's opt-in, but it's still your notes leaving your devices.
