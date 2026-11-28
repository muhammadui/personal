import { b64urlDecode, b64urlEncode } from "./web-push"

/** Small JWT and key helpers for the native push senders. WebCrypto only, so it runs on Workers. */
const enc = new TextEncoder()

/**
 * DER bytes of a PEM private key ("-----BEGIN PRIVATE KEY-----", PKCS #8). Accepts keys whose
 * line breaks were pasted as literal "\n" (common when a key is stored as a secret).
 */
export function pemToDer(pem: string): Uint8Array {
  const body = pem
    .replace(/\\n/g, "\n")
    .replace(/-----(BEGIN|END) [A-Z ]+-----/g, "")
    .replace(/\s+/g, "")
  if (!body) throw new Error("empty PEM key")
  return b64urlDecode(body) // also reads standard base64
}

export function importEcPrivateKey(pem: string): Promise<CryptoKey> {
  return crypto.subtle.importKey("pkcs8", pemToDer(pem) as BufferSource, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"])
}

export function importRsaPrivateKey(pem: string): Promise<CryptoKey> {
  return crypto.subtle.importKey("pkcs8", pemToDer(pem) as BufferSource, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"])
}

/** Signed compact JWT. ES256 signatures from WebCrypto are already raw r||s, as JWS wants. */
export async function signJwt(header: Record<string, unknown>, claims: Record<string, unknown>, key: CryptoKey): Promise<string> {
  const input = `${b64urlEncode(enc.encode(JSON.stringify(header)))}.${b64urlEncode(enc.encode(JSON.stringify(claims)))}`
  const algorithm = key.algorithm.name === "ECDSA" ? { name: "ECDSA", hash: "SHA-256" } : { name: "RSASSA-PKCS1-v1_5" }
  const signature = new Uint8Array(await crypto.subtle.sign(algorithm, key, enc.encode(input)))
  return `${input}.${b64urlEncode(signature)}`
}

/** Short-lived credentials (APNs JWT, FCM access token) kept between alarms. */
export interface TokenCache {
  get(key: string, now: number): string | null
  set(key: string, value: string, expiresAt: number): void
  delete(key: string): void
}

export class MemoryTokenCache implements TokenCache {
  private entries = new Map<string, { value: string; expiresAt: number }>()
  get(key: string, now: number) {
    const e = this.entries.get(key)
    return e && e.expiresAt > now ? e.value : null
  }
  set(key: string, value: string, expiresAt: number) {
    this.entries.set(key, { value, expiresAt })
  }
  delete(key: string) {
    this.entries.delete(key)
  }
}
