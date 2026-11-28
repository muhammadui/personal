# Reminder notifications: field test (by hand)

Real-device behaviour (permission prompts, background push, lock screen) cannot be covered by automated tests. Tick a row only after you have seen it happen on the device. Modelled on Chop's `PUSH-FIELD-TEST.md`.

## Before you start
- Open `https://notes.muhammadbniu.com` and sign in.
- iPhone: Safari → Share → **Add to Home Screen**, then open Personal from the Home Screen icon (Web Push only works there, iOS 16.4+).
- Set a reminder on a task (task → Reminder → custom time, 2 minutes from now). Allow notifications when asked. Settings → Notifications should say "On".

## Matrix
| # | Device | Situation | Expected | Result |
|---|---|---|---|---|
| 1 | Mac Chrome | App open and visible | Banner inside the app with Done / Snooze / Open | |
| 2 | Mac Chrome | Tab in background | System notification | |
| 3 | Mac Chrome | Tab closed, Chrome running | System notification (Web Push) | |
| 4 | iPhone (Home Screen app) | App open | Banner inside the app | |
| 5 | iPhone (Home Screen app) | App closed, phone unlocked | Notification | |
| 6 | iPhone (Home Screen app) | Phone locked | Notification on the lock screen | |
| 7 | iPhone (Home Screen app) | Airplane mode at the reminder time, back online 5 min later | Notification arrives after reconnecting | |
| 8 | iPhone Safari tab (not installed) | Any | No push (expected); bell + banner when the app is open; Settings explains Add to Home Screen | |
| 9 | Two devices | Mark Done on the Mac | iPhone bell item shows as read after it opens or syncs; no second alert for the same reminder | |
| 10 | Any | Tap the notification | Opens the reminder screen with Done / Snooze 15 min / Snooze 1 hour / Open item | |
| 11 | Any | Daily reminder | Arrives again the next day at the same local time | |

## Phone app (Android and iPhone)
Install the development or store build, sign in, and create a reminder 2 minutes ahead with an early alert 1 minute before. Allow notifications when asked.

| # | Device | Situation | Expected | Result |
|---|---|---|---|---|
| 12 | Android | Data off (airplane mode), app closed, phone locked | Early alert ("In 1 min · …") then the alert at the time, on the lock screen, with the reminder vibration | Pixel 7a emulator, Android 17: seen 2026-11-28 (N-B5): airplane mode, app process killed, screen off; both alerts and the repeat arrived on the minute in the Reminders channel with Done / Snooze 10 min. The emulator has no PIN, so "locked" was screen off. Real phone not tried |
| 13 | Android | Press **Done** on the lock screen, data still off | Notification goes; no repeats ring; once data is back on and the app opens, the server and other devices show the reminder done | Pixel 7a emulator: seen 2026-11-28 (N-B5): Done pressed with the app process killed and airplane mode on; all three notifications went, the two remaining repeats never rang, and the acknowledgement reached the server when the app was opened online |
| 14 | Android | Press **Snooze 10 min** | Notification goes; it rings again 10 minutes later | |
| 15 | Android | Restart the phone before the reminder time | Still rings at the time | |
| 16 | Android | Mark Done on the web before the time, then open the phone app (or let it sync) | Phone does not ring | |
| 17 | Android (Firebase set up) | Reminder made on the web, phone never opened since | Push arrives with Done / Snooze buttons, once | |
| 18 | Android (Firebase set up) | Phone app scheduled the same alert locally | Only one notification for the alert | |
| 19 | iPhone | Data off, app closed, phone locked | Both alerts on the lock screen | |
| 20 | iPhone | Long-press the notification, **Done** | Notification goes; no repeats | |
| 21 | iPhone (APNs set up) | Reminder made on the web, phone never opened since | Push arrives with Done / Snooze buttons, once | |
| 22 | Any phone | Sign out | No more reminders from that account on this phone | |

## Sign-off
| Tester | Date | Notes |
|---|---|---|
| | | |
