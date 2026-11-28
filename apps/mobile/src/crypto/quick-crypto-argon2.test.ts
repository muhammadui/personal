import { nodeArgon2 } from "../../scripts/node-argon2.mjs"
import { prehashPassword, setArgon2id, wasmArgon2id } from "@personal/client"
import { afterEach, describe, expect, it } from "vitest"
import { nodeStyleArgon2id, type NodeStyleArgon2 } from "./quick-crypto-argon2"

// react-native-quick-crypto copies Node's `crypto.argon2` API, so Node's own implementation
// stands in for it here. On the phone the same adapter wraps the native module.
afterEach(() => setArgon2id(wasmArgon2id))

describe("phone Argon2id adapter", () => {
  it("gives the prehash the web app has always sent (packages/client password.test.ts vector)", async () => {
    setArgon2id(nodeStyleArgon2id(nodeArgon2))
    const expected = "ac730e8f92216c60b1d6960b735ff05b5044a5e449052d428a25b4d7e5c17bef"
    expect(await prehashPassword("ada@example.com", "correct horse battery staple")).toBe(expected)
    expect(await prehashPassword("  Ada@Example.com ", "correct horse battery staple")).toBe(expected)
  })

  it("matches hash-wasm byte for byte on the locked-note style parameters", async () => {
    const impl = nodeStyleArgon2id(nodeArgon2)
    const params = { password: "1234", salt: new Uint8Array(16).fill(7), iterations: 3, memorySize: 8192, parallelism: 1, hashLength: 32 }
    expect(Array.from(await impl(params))).toEqual(Array.from(await wasmArgon2id(params)))
  })

  it("passes errors on", async () => {
    const failing: NodeStyleArgon2 = (_a, _p, cb) => cb(new Error("out of memory"), new Uint8Array())
    await expect(nodeStyleArgon2id(failing)({ password: "x", salt: new Uint8Array(16), iterations: 1, memorySize: 8, parallelism: 1, hashLength: 32 })).rejects.toThrow(
      "out of memory",
    )
  })
})
