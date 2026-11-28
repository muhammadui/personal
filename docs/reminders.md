# Reminders and notifications

Every reminder fires through two channels: the device's own scheduler (works offline, app open) and the server's `UserHub` Durable Object, which sends Web Push at the due time (works with the app closed and the phone locked). Both use the same deterministic occurrence ID as the notification `tag`, so the user sees one alert.

Push works exactly like the owner's Chop app (`../chop/frontend`: `public/sw.js`, `hooks/use-push-notifications.ts`, `lib/push/send.ts`).

## Flow
1. Reminder saved → synced like any record. The push handler forwards changed `reminders` and `reminder_occurrences` rows to the user's `UserHub`.
2. `UserHub` keeps the user's schedule in its own SQLite storage and sets one alarm for the earliest due, unacknowledged occurrence.
3. When the alarm fires, `UserHub` sends a Web Push to each of the user's subscriptions with `tag` = occurrence ID and TTL 24 hours, then sets the next alarm (next reminder, or next recurrence).
4. If the phone is offline or asleep, the push service (Apple/Google) holds the message and delivers it when the phone is back, within the TTL. Older ones show in the app as "Missed at <time>".
5. Device channel: while the app is open, the local scheduler sets timers for occurrences due in the next 24 hours. When one fires, the app shows it in the bell and, if the tab is hidden, as a system notification with the same `tag` (a duplicate replaces, never stacks).
6. Done / Snooze / Open: tapping the notification opens the app on the item. Done and Snooze write `reminder_occurrences` through sync; other devices mark the bell item read on their next sync.

## Alerts (early alerts and repeats)
- Any reminder can have early alerts (`alerts_before`, minutes before the time, up to 6) and repeats (`nag_every_min`, `nag_count`): after the time it alerts again every N minutes, up to the count, until the occurrence is acknowledged. Done or Snooze on any device stops the rest.
- The alert times come from `occurrenceAlerts` in `packages/core/src/alerts.ts`, used by both the device scheduler and `UserHub`, so both channels send the same alerts.
- Each alert has its own key and notification tag (`<occurrenceId>@<offset>`; the alert at the time keeps the occurrence id), so every alert makes a sound instead of silently replacing the last one.
- Standalone reminders (`target_type: "standalone"`): a reminder of its own, with a title and optional details, made from quick add and listed on `/reminders`.
- Web app, phone offline (data off) and app closed: nothing can alert at that moment, because a web app on iPhone cannot schedule notifications on the device itself. The push service holds each alert and delivers it as soon as the phone is back online (up to 24 h). With the app open, the device's own timers alert even offline.
- Phone app (Android, iPhone): alerts are handed to the phone's own scheduler ahead of time, so they ring with data off, the app closed and the phone locked ("Phone app: local notifications" below).

## Rules
- Occurrence ID: `uuidv5(reminderId + ":" + fireAtUtcISO)`. Devices and server compute it independently.
- Snooze: acknowledges the current occurrence and creates a one-off reminder at the snooze time (5 min, 15 min, 1 hour, tomorrow 09:00, custom).
- Recurring: RRULE subset (`FREQ=DAILY|WEEKLY|MONTHLY|YEARLY`, `INTERVAL`, `BYDAY`). The next occurrence is computed in the reminder's IANA timezone, so 09:00 weekly stays 09:00 local.
- Missed (device asleep/offline, push expired): on open, any past-due unacknowledged occurrence shows once, labelled "Missed at <time>".
- Clearing elsewhere: a notification acknowledged on one device clears on the others when they next open or sync. Web Push cannot silently remove a notification on iPhone.
- Permission: ask the first time the user sets a reminder, never on first launch, with one line explaining why. If denied, the bell and in-app banner still work; Settings explains how to enable.
- Quiet hours (phase 2).

## Web Push
- VAPID keys generated once (`pnpm --filter api vapid:generate`), stored as Worker secrets; the public key is served to the app at `/api/push/vapid-public-key`.
- Subscriptions: `POST /api/push/subscribe` with the browser's subscription JSON and the device ID; stored in the user's `UserHub`. A 404/410 from the push service deletes the subscription (as in Chop).
- Sender: WebCrypto (VAPID ES256 JWT + RFC 8291 `aes128gcm`), no Node APIs, so it runs in the Worker.
- Service worker `push` handler shows `{ title, body, url, tag }`; `notificationclick` focuses an open window and navigates, or opens one (as in Chop).
- iPhone: Web Push works only for the PWA added to the home screen (iOS 16.4+). No action buttons on iPhone; tapping opens the app.

## Native push (phone apps)
The phone apps get the same alerts as Web Push, sent by the same `UserHub` alarm, through Apple (APNs) for iPhones and Google (FCM) for Android. The phone also schedules its own local notifications (N-B5); the push is the backup for when the phone has not synced yet.

### Endpoints (signed-in, see docs/auth.md "Native apps")
- `POST /api/push/native/register` with `{ deviceId, platform: "ios" | "android", token }`. iPhone: the APNs device token as hex. Android: the FCM registration token. Validated by `nativePushTokenSchema` in `packages/core/src/push.ts`. One token per device: a new token replaces that device's old one.
- `POST /api/push/native/unregister` with `{ token }`. The app calls this before signing out, so the next account on the phone does not get the old account's reminders.
- Tokens live in the user's `UserHub` storage beside the Web Push subscriptions.

### What a push carries
- Same title and body text as Web Push (`alertContent` in `apps/api/src/hub/schedule.ts`): "Reminder · 4:00 pm" and the reminder's details.
- Fields: `type: "reminder"`, `reminderId`, `occurrenceId`, `alertKey`, `title`, `body`, `url` (type `NativeReminderPush` in `packages/core`).
- iPhone (APNs): a normal alert with `category: "reminder"` (the app registers the Done and Snooze buttons under that name), `thread-id` = occurrence id, and `apns-collapse-id` = alert key. The custom fields sit beside `aps`.
- Android (FCM): a data-only, high-priority message, `collapse_key` = alert key, with `categoryId: "reminder"` and `tag` = alert key in `data`. The app shows the notification itself, so it can add the Done and Snooze buttons.
- The phone uses the alert key as the identifier of its own scheduled notification too. A push for an alert the phone already showed replaces it instead of showing it twice.
- Time to live is 24 hours, as for Web Push.
- Dead tokens are deleted: APNs 410, or 400 `BadDeviceToken` / `Unregistered`; FCM 404 or `UNREGISTERED`.

### How it is sent
- Written with WebCrypto only (`apps/api/src/push/apns.ts`, `fcm.ts`, `native.ts`), no Node SDKs.
- APNs: a JWT signed with ES256 from the .p8 key, reused for 50 minutes (Apple allows 20 to 60).
- FCM: a service-account JWT signed with RS256 is exchanged for an OAuth access token, reused until 5 minutes before it expires. Both are cached in the `UserHub`.
- If the secrets for a platform are missing, pushes to that platform are skipped, with one log line.

### Setting it up (owner)
Native push needs an Apple Developer account (paid, for iPhones) and a free Firebase project (for Android). Set each value with `wrangler secret put <NAME>` in `apps/api` (or in the Cloudflare dashboard under the Worker's settings, Variables and Secrets). For local testing, put them in `apps/api/.dev.vars`.

iPhone (APNs):
1. Sign in at developer.apple.com, open Certificates, Identifiers & Profiles, then Keys.
2. Create a key, tick "Apple Push Notifications service (APNs)", and download the `.p8` file. Apple lets you download it only once; keep it somewhere safe.
3. `APNS_PRIVATE_KEY_P8`: the whole contents of the `.p8` file, including the BEGIN and END lines.
4. `APNS_KEY_ID`: the 10-character Key ID shown next to the key.
5. `APNS_TEAM_ID`: the 10-character Team ID, shown under Membership details.
6. `APNS_BUNDLE_ID`: the iPhone app's bundle identifier (the same as in the Expo app config, for example `com.muhammadbniu.personal`).
7. `APNS_ENV`: `sandbox` while testing a development build from Xcode or Expo; `production` (or leave empty) for TestFlight and App Store builds.

Android (FCM):
1. Go to console.firebase.google.com and create a project (free; Google Analytics is not needed).
2. Add an Android app with the app's package name, and download `google-services.json` for the phone app build.
3. Open Project settings, then Service accounts, and click "Generate new private key". A JSON file downloads.
4. `FCM_SERVICE_ACCOUNT_JSON`: the whole contents of that JSON file.
5. Check that "Firebase Cloud Messaging API (V1)" is enabled under Project settings, then Cloud Messaging.

To check: sign in on the phone, allow notifications, set a reminder two minutes ahead, close the app and lock the phone. Then follow `docs/push-field-test.md`.

## Phone app: local notifications
The phone app (`apps/mobile/src/reminders/`) hands upcoming alerts to the phone's own scheduler (expo-notifications), so they ring at the exact minute with no network, the app closed and the phone locked.

- What is scheduled: `upcomingAlerts` from `@personal/client` with a 7-day horizon, soonest first, at most 60 (iPhone keeps at most 64 pending local notifications per app). Title and body are the same as Web Push and the native push (`alertBody`).
- Identifier = alert key. Scheduling again replaces, so the planner (`planLocalAlerts`, pure and unit tested) only schedules what is new or changed, cancels what is no longer wanted and takes down notifications on screen whose occurrence is done or snoozed (or whose reminder was cancelled). A notification for a reminder the phone has not synced yet is left alone.
- When: after every local change to `reminders` or `reminder_occurrences`, after every sync, when the app opens or goes to the background. Done on another device therefore clears the alerts here on the next sync.
- Android: channel "Reminders" (`reminders`), importance max, the reminder vibration (200, 120, 200, 120, 200 ms, as `REMINDER_VIBRATION` on the web). Exact alarms: the app declares `USE_EXACT_ALARM` (granted at install on Android 13+; Google Play allows it for apps whose core function is reminders or calendars) and `SCHEDULE_EXACT_ALARM` (Android 12). If exact alarms are turned off, the app explains once and opens the system setting; if the user declines, reminders still fire, possibly a few minutes late. After a reboot or an app update, expo-notifications schedules the saved notifications again itself (its boot receiver); the app also reschedules on every start.
- Buttons (category `reminder`): **Done** and **Snooze 10 min**. They work from the lock screen without unlocking or opening the app. Both call the shared `acknowledgeOccurrence` (one local write plus the outbox; Snooze makes a new reminder 10 minutes later, as everywhere else), then the occurrence's other alerts are cancelled and taken off the screen. With the app closed, Android runs them in a background task (`notification-events.ts`) that opens the account's store, writes, and tries one sync; offline, the outbox sends it on the next sync (when the app is next opened online; checked on the emulator). The phone has no "Snooze…" picker in the notification; tapping opens the app.
- Tapping the notification opens the app and hands the reminder's link (`/reminders/<occurrenceId>?reminder=…&at=…`) to `takeOpenedReminder()` / `onReminderOpened()` for the reminder screen.
- Permission: asked the first time there is an alert to schedule (never at first launch). If it is refused, alerts are still scheduled but the phone does not show them.
- Sign-out: every scheduled and shown reminder notification is removed, after the push token is unregistered.

### Native push on the phone
- The app asks the OS for its push token (FCM on Android, APNs on iPhone) once notifications are allowed, sends it to `/api/push/native/register` with the session cookie, and sends it again whenever the OS hands out a new token. The token is kept in secure storage so sign-out can unregister it.
- Android data-only pushes: expo-notifications shows them itself from the `title`, `message`, `channelId`, `categoryId` and `tag` data keys (the server sends all of them), so the Done and Snooze buttons are there and the identifier is the alert key; a push for an alert the phone already scheduled or showed replaces it instead of adding a second one. The background task then checks the local store: if this phone already marked the occurrence done, it takes the notification down.
- Until the owner adds the files below, the token call fails on Android ("Default FirebaseApp is not initialized") and on iPhone builds without the push entitlement. The app logs one line (`[push] No FCM token on this build; local reminders only.`) and local reminders work as normal.

### What the owner adds later for real push on phones
- Android: create the Firebase project (see "Setting it up" above), download `google-services.json`, put it at `apps/mobile/google-services.json` and add `"googleServicesFile": "./google-services.json"` under `expo.android` in `apps/mobile/app.json`. Then rebuild the app. Set `FCM_SERVICE_ACCOUNT_JSON` on the Worker.
- iPhone: with the paid Apple Developer account, the app's identifier needs the Push Notifications capability (Expo's build does this from the expo-notifications plugin, which adds the `aps-environment` entitlement). Set the `APNS_*` secrets on the Worker; `APNS_ENV=sandbox` for builds run from Xcode or `expo run:ios`.
- Neither is needed for local reminders.

## Calendar link
A private, one-way iCalendar feed the owner adds once to Google Calendar, Apple Calendar or Outlook (Settings → Calendar). The owner approved that reminder and task titles go to the calendar provider through this link.

- `POST /api/calendar/link` (signed in): makes a new link and returns `{ url, createdAt }`. The URL is shown once; making a new one replaces the old one, which then stops working.
- `GET /api/calendar/link` (signed in): `{ exists, createdAt }`. `DELETE /api/calendar/link` (signed in): turns the link off.
- `GET /api/calendar/<token>.ics`: no cookie; the token is the credential (see `security.md`). Unknown or turned-off tokens get 404. `Content-Type: text/calendar; charset=utf-8`, `Cache-Control: private, max-age=300`.
- Contents (`apps/api/src/calendar/feed.ts`): reminders with status `scheduled` and not deleted, and open, not deleted tasks with a due date. Titles only; never reminder details or task notes.
  - One-off reminder: an event at `fire_at` (UTC), 15 minutes long, with each early alert (`alerts_before`) as a VALARM.
  - Repeating reminder: one event with `RRULE` and `DTSTART;TZID=<reminder timezone>` plus a VTIMEZONE (built from Intl: one STANDARD block for fixed zones such as Africa/Lagos, yearly rules for zones with daylight saving). Weeks start on Monday (`WKST=MO`). If the first time is not on one of the chosen weekdays, it is a separate one-off event (`<id>-first`).
  - Rules RRULE cannot say the way the app runs them are listed one by one for the past 7 and next 60 days: monthly on the 29th–31st and yearly on 29 February (the app moves these to an earlier day in short months), and zones whose clock changes follow no yearly rule.
  - Task with a time: a 15-minute event at `due_at`. Date-only task: an all-day event on its date in the user's time zone (from settings).
  - A one-off task reminder at the task's own due time is shown once, as the task, with the reminder's early alerts.
  - Locked notes: nothing from them is written. A reminder on a locked note, or on a task inside one, is called "Reminder"; such a task is called "Task". The feed query reads notes for their id only.
  - UIDs are `<record id>@personal` (expanded occurrences add `-<UTC time>`), so calendar apps update events in place.
- Cost: one transaction (find the user by token hash, then one `records` query under the user's row-level security), then string building. Time zones and repeat steps use arithmetic, not Intl per record. A test builds a 500-record feed and checks it uses under 5 ms of CPU.
- Google refreshes subscribed calendars every few hours, so changes can take that long to show there. Apple and Outlook usually refresh more often.

## Notification centre
Bell in the top bar: fired reminders, sync problems ("3 changes waiting to sync"), account notices; newest first; unread count; synced across devices (`notifications` records, ID `uuidv5("notification:" + occurrenceId)` for reminders).

## Manual device test matrix
Like Chop's `PUSH-FIELD-TEST.md`: `docs/push-field-test.md` lists each platform (iPhone installed PWA, Android installed PWA, Android Chrome tab, Mac Chrome) with app open, app closed, phone locked, and phone offline then online.
