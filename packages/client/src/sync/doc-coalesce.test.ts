import { base64ToBytes, newId } from "@personal/core"
import { afterEach, describe, expect, it } from "vitest"
import * as Y from "yjs"
import { PersonalDb, deleteLocalData } from "../data/db"
import { Store } from "../data/store"
import { coalesceDocOutbox } from "./doc-coalesce"
import { SyncEngine } from "./engine"
import { FakeSyncServer } from "./fake-server"
import { compactNoteDoc, openNoteDoc } from "./note-docs"
import { encryptBytes } from "./note-crypto"

const cleanup: (() => Promise<void> | void)[] = []
afterEach(async () => {
  for (const c of cleanup.splice(0)) await c()
})

function device(server: FakeSyncServer, name: string) {
  const dbName = `${newId()}-${name}`
  const db = new PersonalDb(dbName)
  const store = new Store(db, name)
  /** When set, the server handles each request but the device never sees the response. */
  const network = { loseResponses: false }
  const fetch: typeof globalThis.fetch = async (input, init) => {
    const res = await server.fetch(input, init)
    if (network.loseResponses) throw new TypeError("Failed to fetch")
    return res
  }
  const engine = new SyncEngine(store, { fetch, openSocket: () => null })
  cleanup.push(async () => {
    engine.stop()
    db.close()
    await deleteLocalData(dbName)
  })
  return { db, store, engine, network }
}

const flush = () => new Promise((r) => setTimeout(r, 10))

/** Text of a note as the server holds it. */
function serverText(server: FakeSyncServer, noteId: string): string {
  const doc = new Y.Doc()
  for (const d of server.docs.filter((x) => x.noteId === noteId)) Y.applyUpdate(doc, base64ToBytes(d.update))
  return doc.getText("t").toString()
}

describe("doc outbox coalescing", () => {
  it("30 small updates for one note are pushed as one doc update", async () => {
    const server = new FakeSyncServer()
    const laptop = device(server, "laptop")
    const noteId = newId()
    const otherNote = newId()
    const a = openNoteDoc(laptop.store, noteId)
    const b = openNoteDoc(laptop.store, otherNote)
    await Promise.all([a.ready, b.ready])
    for (let i = 0; i < 30; i++) a.doc.getText("t").insert(i, String.fromCharCode(97 + (i % 26)))
    b.doc.getText("t").insert(0, "x")
    b.doc.getText("t").insert(1, "y")
    // Edits are saved one after another; wait for all of them rather than a fixed delay.
    await a.saved()
    await b.saved()
    expect(await laptop.db.doc_outbox.where("note_id").equals(noteId).count()).toBe(30)

    await laptop.engine.syncNow()
    expect(laptop.engine.getStatus().lastError).toBeNull()
    expect(server.docs.filter((d) => d.noteId === noteId)).toHaveLength(1)
    expect(server.docs.filter((d) => d.noteId === otherNote)).toHaveLength(1)
    expect(await laptop.store.pendingCount()).toBe(0)
    const expected = a.doc.getText("t").toString()
    expect(serverText(server, noteId)).toBe(expected)

    // The local log holds the merged row instead of the 30, and the server copy is not stored twice.
    expect(await laptop.db.doc_updates.where("note_id").equals(noteId).count()).toBe(1)
    await laptop.engine.syncNow()
    expect(await laptop.db.doc_updates.where("note_id").equals(noteId).count()).toBe(1)

    // A second device gets the same text, and the open editor on the first is unaffected.
    const phone = device(server, "phone")
    await phone.engine.syncNow()
    const p = openNoteDoc(phone.store, noteId)
    await p.ready
    expect(p.doc.getText("t").toString()).toBe(expected)
    expect(a.doc.getText("t").toString()).toBe(expected)
    a.close()
    b.close()
    p.close()
  })

  it("leaves encrypted rows, snapshot rows and the rows before a snapshot alone", async () => {
    const server = new FakeSyncServer()
    const { db, store } = device(server, "d")
    const key = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"])
    const update = (text: string) => {
      const doc = new Y.Doc()
      doc.getText("t").insert(0, text)
      return Y.encodeStateAsUpdate(doc)
    }
    const locked = newId()
    for (const t of ["a", "b", "c"]) await store.writeDocUpdate(locked, await encryptBytes(key, update(t)))

    const plain = newId()
    await store.writeDocUpdate(plain, update("1"))
    await store.writeDocUpdate(plain, update("2"))
    await db.doc_outbox.add({ id: newId(), note_id: plain, update: update("snap"), compacts_up_to: 7 })
    await store.writeDocUpdate(plain, update("3"))
    await store.writeDocUpdate(plain, update("4"))

    expect(await coalesceDocOutbox(store)).toBe(1)
    expect(await db.doc_outbox.where("note_id").equals(locked).count()).toBe(3)
    const rows = await db.doc_outbox.where("note_id").equals(plain).sortBy("seq")
    // "1", "2", the snapshot, then one merged row for "3" and "4".
    expect(rows.map((r) => r.compacts_up_to ?? null)).toEqual([null, null, 7, null])
    const merged = new Y.Doc()
    Y.applyUpdate(merged, rows[3]!.update)
    expect(merged.getText("t").toString()).toHaveLength(2)
    expect(await coalesceDocOutbox(store)).toBe(0) // nothing left to merge
  })

  it("does not block compaction afterwards (merged rows push, then the note compacts)", async () => {
    const server = new FakeSyncServer()
    const { db, store, engine } = device(server, "d")
    const noteId = newId()
    const a = openNoteDoc(store, noteId)
    await a.ready
    for (let i = 0; i < 5; i++) a.doc.getText("t").insert(0, "x")
    await flush()
    await engine.syncNow()
    a.doc.getText("t").insert(0, "y")
    await flush()
    await engine.syncNow()
    expect(await compactNoteDoc(store, noteId, 2)).toBe(true)
    await engine.syncNow()
    expect(server.docs.filter((d) => d.noteId === noteId)).toHaveLength(1)
    expect(serverText(server, noteId)).toBe("yxxxxx")
    expect(await db.doc_outbox.count()).toBe(0)
    a.close()
  })

  it("random edits, syncs and lost push responses on two devices converge with coalescing (seeded, 25 runs)", async () => {
    // A small seeded generator (mulberry32) keeps runs reproducible without a new dependency.
    const rng = (seed: number) => () => {
      seed = (seed + 0x6d2b79f5) | 0
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296
    }
    for (let run = 0; run < 25; run++) {
      const random = rng(run + 1)
      const pick = (n: number) => Math.floor(random() * n)
      const server = new FakeSyncServer()
      const devices = [device(server, "a"), device(server, "b")]
      const noteId = newId()
      const docs = devices.map((d) => openNoteDoc(d.store, noteId))
      await Promise.all(docs.map((d) => d.ready))
      const steps = 1 + pick(30)
      for (let i = 0; i < steps; i++) {
        const which = pick(2)
        const text = docs[which]!.doc.getText("t")
        const kind = pick(4)
        if (kind <= 1) text.insert(Math.min(pick(30), text.length), "abcdef".slice(pick(5)).slice(0, 1 + pick(3)))
        else if (kind === 2) {
          await flush()
          await devices[which]!.engine.syncNow()
        } else {
          // A push whose response is lost: the server applies it, the device keeps its outbox
          // and later merges those rows again under a fresh id.
          await flush()
          const d = devices[which]!
          d.network.loseResponses = true
          await d.engine.syncNow()
          d.network.loseResponses = false
        }
      }
      await flush()
      for (let round = 0; round < 2; round++) for (const d of devices) await d.engine.syncNow()
      const texts = docs.map((d) => d.doc.getText("t").toString())
      expect(texts[1], `run ${run}`).toBe(texts[0])
      expect(serverText(server, noteId), `run ${run}`).toBe(texts[0])
      for (const d of devices) expect(await d.store.pendingCount()).toBe(0)
      for (const d of docs) d.close()
      for (const c of cleanup.splice(0)) await c()
    }
  }, 120_000)
})
