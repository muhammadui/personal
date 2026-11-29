// App entry. IndexedDB must exist before anything imports Dexie, so it is installed first.
import "./src/storage/install-indexeddb"
// Native Argon2id for the password prehash and locked notes (Hermes has no WebAssembly).
import "./src/crypto/install-argon2"
// Native AES-GCM for locked notes (crypto.subtle importKey / encrypt / decrypt).
import "./src/crypto/install-subtle"
// Reminder notification task and listener, defined in module scope so the OS can run them with
// the app in the background or closed (Done / Snooze buttons, Android data-only pushes).
import "./src/reminders/notification-events"
import "expo-router/entry"
