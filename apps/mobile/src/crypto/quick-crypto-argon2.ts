import type { Argon2id } from "@personal/client"

/** The Node.js `crypto.argon2` signature, which react-native-quick-crypto copies. */
export type NodeStyleArgon2 = (
  algorithm: "argon2id",
  params: { message: string; nonce: Uint8Array; passes: number; memory: number; parallelism: number; tagLength: number },
  callback: (err: Error | null, result: Uint8Array) => void,
) => void

/**
 * Argon2id for `setArgon2id` on a phone. Hermes has no WebAssembly, so hash-wasm cannot run;
 * react-native-quick-crypto runs Argon2id natively (OpenSSL) off the JS thread and gives the
 * same bytes as the web for the same inputs (docs/decisions.md, "Argon2id on phones").
 */
export function nodeStyleArgon2id(argon2: NodeStyleArgon2): Argon2id {
  return (p) =>
    new Promise((resolve, reject) => {
      argon2(
        "argon2id",
        { message: p.password, nonce: p.salt, passes: p.iterations, memory: p.memorySize, parallelism: p.parallelism, tagLength: p.hashLength },
        (err, out) => {
          if (err) reject(err)
          else resolve(new Uint8Array(out.buffer, out.byteOffset, out.byteLength).slice())
        },
      )
    })
}
