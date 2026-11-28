// App entry. IndexedDB must exist before anything imports Dexie, so it is installed first.
import "./src/storage/install-indexeddb"
// Native Argon2id for the password prehash and locked notes (Hermes has no WebAssembly).
import "./src/crypto/install-argon2"
import "expo-router/entry"
