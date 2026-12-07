import { subtle } from "react-native-quick-crypto"

/**
 * AES-GCM for locked notes (packages/client/src/sync/note-crypto.ts): the shared code calls
 * crypto.subtle.importKey / encrypt / decrypt, which Hermes lacks. react-native-quick-crypto
 * (already used for Argon2id) implements them natively with OpenSSL. Only the three methods the
 * lock code uses are added, and only if missing; `digest` stays on expo-crypto (polyfills.ts).
 */
type Subtle = Pick<SubtleCrypto, "importKey" | "encrypt" | "decrypt">
const g = globalThis as { crypto?: { subtle?: Partial<Subtle> } }
const target = (g.crypto ??= {}).subtle ?? ((g.crypto.subtle = {}) as Partial<Subtle>)
const native = subtle as unknown as Subtle

if (!target.importKey) target.importKey = native.importKey.bind(native) as Subtle["importKey"]
if (!target.encrypt) target.encrypt = native.encrypt.bind(native) as Subtle["encrypt"]
if (!target.decrypt) target.decrypt = native.decrypt.bind(native) as Subtle["decrypt"]
