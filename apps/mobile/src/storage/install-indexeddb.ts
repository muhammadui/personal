import "./polyfills"
import { openExpoSqlite } from "./expo-sqlite"
import { installIndexedDb } from "./indexeddb"

// Must run before `dexie` is first imported: Dexie reads `indexedDB` when it loads.
installIndexedDb(globalThis, openExpoSqlite)
