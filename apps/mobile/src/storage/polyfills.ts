import { getRandomValues } from "expo-crypto"

// Small gaps in Hermes that the storage stack hits. Each is added only if missing.

// Hermes has no Web Crypto. uuid (record ids, rule 3) needs crypto.getRandomValues.
const g = globalThis as { crypto?: { getRandomValues?: unknown } }
if (!g.crypto) g.crypto = {}
if (!g.crypto.getRandomValues) g.crypto.getRandomValues = getRandomValues

// indexeddbshim uses Array.prototype.toSorted (ES2023), which Hermes lacks.
const proto = Array.prototype as { toSorted?: unknown }
if (typeof proto.toSorted !== "function") {
  Object.defineProperty(Array.prototype, "toSorted", {
    value: function toSorted<T>(this: T[], compare?: (a: T, b: T) => number): T[] {
      return Array.prototype.slice.call(this).sort(compare) as T[]
    },
    writable: true,
    configurable: true,
  })
}
