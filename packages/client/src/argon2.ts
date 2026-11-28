import { argon2id as hashWasmArgon2id } from "hash-wasm"

/**
 * Argon2id is used twice on the device: the password prehash (docs/auth.md) and the locked-note
 * key (docs/security.md). The default runs hash-wasm (WebAssembly), which works in browsers and
 * Node. A platform without WebAssembly (React Native's Hermes) installs a native implementation
 * with `setArgon2id` once at start-up. It must return the same bytes for the same inputs.
 */
export type Argon2idParams = {
  /** Already NFKC-normalised by the caller. */
  password: string
  salt: Uint8Array
  iterations: number
  /** In KiB. */
  memorySize: number
  parallelism: number
  hashLength: number
}

export type Argon2id = (params: Argon2idParams) => Promise<Uint8Array>

export const wasmArgon2id: Argon2id = (p) => hashWasmArgon2id({ ...p, outputType: "binary" })

let current: Argon2id = wasmArgon2id

/** Replace the Argon2id implementation for the whole app. */
export function setArgon2id(impl: Argon2id): void {
  current = impl
}

export function argon2id(params: Argon2idParams): Promise<Uint8Array> {
  return current(params)
}
