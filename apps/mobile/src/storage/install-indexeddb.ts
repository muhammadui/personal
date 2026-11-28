import { getRandomValues } from "expo-crypto"
import { openExpoSqlite } from "./expo-sqlite"
import { installIndexedDb } from "./indexeddb"

// Hermes has no Web Crypto. uuid (record ids, rule 3) needs crypto.getRandomValues.
const g = globalThis as { crypto?: { getRandomValues?: unknown } }
if (!g.crypto) g.crypto = {}
if (!g.crypto.getRandomValues) g.crypto.getRandomValues = getRandomValues

// Must run before `dexie` is first imported: Dexie reads `indexedDB` when it loads.
installIndexedDb(globalThis, openExpoSqlite)
