import { afterEach, describe, expect, it } from "vitest"
import { setArgon2id, wasmArgon2id, type Argon2idParams } from "../argon2"
import { prehashPassword } from "./password"

afterEach(() => setArgon2id(wasmArgon2id))

describe("password prehash", () => {
  it("matches the value the web app has always sent (so existing accounts keep signing in)", async () => {
    // Computed with the original apps/app/src/lib/password.ts (hash-wasm, hex output).
    const expected = "ac730e8f92216c60b1d6960b735ff05b5044a5e449052d428a25b4d7e5c17bef"
    expect(await prehashPassword("ada@example.com", "correct horse battery staple")).toBe(expected)
    expect(await prehashPassword("  Ada@Example.com ", "correct horse battery staple")).toBe(expected)
  })

  it("uses the installed Argon2id implementation with the documented parameters", async () => {
    const calls: Argon2idParams[] = []
    setArgon2id(async (p) => {
      calls.push(p)
      return new Uint8Array(32).fill(0xab)
    })
    expect(await prehashPassword("a@b.c", "pw")).toBe("ab".repeat(32))
    expect(calls).toHaveLength(1)
    expect(calls[0]).toMatchObject({ password: "pw", iterations: 2, memorySize: 19_456, parallelism: 1, hashLength: 32 })
    expect(calls[0]!.salt).toHaveLength(32)
  })
})
