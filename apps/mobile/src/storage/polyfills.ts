import { CryptoDigestAlgorithm, digest, getRandomValues } from "expo-crypto"

// Small gaps in Hermes that the shared code hits. Each is added only if missing.

type SubtleLike = { digest?: (algorithm: AlgorithmIdentifier, data: BufferSource) => Promise<ArrayBuffer> }
const g = globalThis as { crypto?: { getRandomValues?: unknown; subtle?: SubtleLike } }
if (!g.crypto) g.crypto = {}

// Hermes has no Web Crypto. uuid (record ids, rule 3) needs crypto.getRandomValues.
if (!g.crypto.getRandomValues) g.crypto.getRandomValues = getRandomValues

// The password prehash salts with SHA-256 (packages/client/src/auth/password.ts). Only digest
// is provided here; AES-GCM for locked notes comes from src/crypto/install-subtle.ts.
if (!g.crypto.subtle) g.crypto.subtle = {}
if (!g.crypto.subtle.digest) {
  const algorithms: Record<string, CryptoDigestAlgorithm> = {
    "SHA-1": CryptoDigestAlgorithm.SHA1,
    "SHA-256": CryptoDigestAlgorithm.SHA256,
    "SHA-384": CryptoDigestAlgorithm.SHA384,
    "SHA-512": CryptoDigestAlgorithm.SHA512,
  }
  g.crypto.subtle.digest = (algorithm, data) => {
    const name = typeof algorithm === "string" ? algorithm : algorithm.name
    const mapped = algorithms[name.toUpperCase()]
    if (!mapped) return Promise.reject(new Error(`crypto.subtle.digest: ${name} is not supported`))
    return digest(mapped, data)
  }
}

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
