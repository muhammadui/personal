import { newId } from "@personal/core"
import { afterEach, describe, expect, it } from "vitest"
import { setArgon2id, wasmArgon2id, type Argon2idParams } from "../argon2"
import { addNote } from "../data/actions"
import { PersonalDb, deleteLocalData } from "../data/db"
import { Store } from "../data/store"
import type { Environment } from "../platform"
import { deriveNoteKey } from "./note-crypto"
import { forgetUnlockedKeysWhenHidden, lockNote, unlockedKey, unlockNote } from "./note-lock"

const users: string[] = []
afterEach(async () => {
  setArgon2id(wasmArgon2id)
  for (const u of users.splice(0)) await deleteLocalData(u)
})

/** Fast stand-in for Argon2id so these tests stay quick; records what it was asked. */
function fakeArgon2(calls: Argon2idParams[] = []) {
  setArgon2id(async (p) => {
    calls.push(p)
    const out = new Uint8Array(p.hashLength)
    const bytes = new TextEncoder().encode(p.password)
    out.forEach((_, i) => (out[i] = (bytes[i % bytes.length] ?? 0) ^ (p.salt[i % p.salt.length] ?? 0)))
    return out
  })
  return calls
}

describe("locked notes and the platform", () => {
  it("derives note keys through the installed Argon2id with the documented parameters", async () => {
    const calls = fakeArgon2()
    await deriveNoteKey("1234", "AAAAAAAAAAAAAAAAAAAAAA==")
    expect(calls).toEqual([{ password: "1234", salt: new Uint8Array(16), iterations: 3, memorySize: 65_536, parallelism: 1, hashLength: 32 }])
  })

  it("forgets unlocked keys when the environment says the app went to the background", async () => {
    fakeArgon2()
    const userId = newId()
    users.push(userId)
    const store = new Store(new PersonalDb(userId), "dev")
    const id = await addNote(store)
    await lockNote(store, (await store.db.notes.get(id))!, "1234")
    expect(unlockedKey(id)).toBeDefined()

    let hide: () => void = () => undefined
    const env: Pick<Environment, "onBackground"> = {
      onBackground: (fn) => {
        hide = fn
        return () => (hide = () => undefined)
      },
    }
    const stop = forgetUnlockedKeysWhenHidden(env)
    hide()
    expect(unlockedKey(id)).toBeUndefined()

    await unlockNote((await store.db.notes.get(id))!, "1234")
    expect(unlockedKey(id)).toBeDefined()
    stop()
    hide()
    expect(unlockedKey(id)).toBeDefined()
    store.db.close()
  })
})
