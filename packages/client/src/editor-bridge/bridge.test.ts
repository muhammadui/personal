import { newId, type EditorCommand, type EditorFormatState } from "@personal/core"
import { afterEach, describe, expect, it } from "vitest"
import * as Y from "yjs"
import { PersonalDb, deleteLocalData } from "../data/db"
import { Store } from "../data/store"
import { decryptBytes, isEncrypted } from "../sync/note-crypto"
import { openNoteDoc } from "../sync/note-docs"
import { connectNativeDoc, type NativeDocBridge } from "./native"
import { decodeBytes, encodeBytes, parseEditorMessage, parseNativeMessage, serialise } from "./protocol"
import { connectWebDoc, type WebDocBridge } from "./web"

const cleanup: (() => Promise<void> | void)[] = []
afterEach(async () => {
  for (const c of cleanup.splice(0)) await c()
})

function makeStore() {
  const name = `bridge-${newId()}`
  const db = new PersonalDb(name)
  const store = new Store(db, "phone")
  cleanup.push(async () => {
    db.close()
    await deleteLocalData(name)
  })
  return store
}

/** Wait for queued messages, Dexie writes and timers to settle. */
const settle = () => new Promise((r) => setTimeout(r, 30))

/**
 * A phone and a page joined by an asynchronous, ordered channel, like postMessage and
 * injectJavaScript. Every message is a string, as on the real bridge.
 */
function connect(nativeDoc: Y.Doc, opts: { onState?: (s: EditorFormatState) => void; editable?: boolean } = {}) {
  const toPage: string[] = []
  const toNative: string[] = []
  const commands: EditorCommand[] = []
  let inits = 0
  let pageDoc = new Y.Doc()
  let page: WebDocBridge
  const startPage = () => {
    page = connectWebDoc({
      doc: pageDoc,
      send: (raw) => {
        toNative.push(raw)
        queueMicrotask(() => native.receive(raw))
      },
      onInit: () => void inits++,
      onCommand: (c) => void commands.push(c),
      onTheme: () => undefined,
    })
    page.ready()
  }
  const native: NativeDocBridge = connectNativeDoc({
    doc: nativeDoc,
    theme: "light",
    editable: opts.editable ?? true,
    send: (raw) => {
      toPage.push(raw)
      const target = page
      queueMicrotask(() => target.receive(raw))
    },
    onState: opts.onState,
  })
  startPage()
  return {
    native,
    get page() {
      return page
    },
    get pageDoc() {
      return pageDoc
    },
    toPage,
    toNative,
    commands,
    get inits() {
      return inits
    },
    /** The WebView reloaded (e.g. Android killed its renderer): a fresh page, empty doc. */
    reload() {
      page.close()
      pageDoc = new Y.Doc()
      startPage()
    },
  }
}

const text = (doc: Y.Doc) => doc.getText("t").toString()
const typesOf = (raws: string[]) => raws.map((r) => (JSON.parse(r) as { type: string }).type)

describe("editor bridge: bytes", () => {
  it("round-trips every byte value, empty and large updates exactly", () => {
    const all = new Uint8Array(256).map((_, i) => i)
    const big = new Uint8Array(1_500_000).map((_, i) => (i * 7919) % 256)
    for (const bytes of [new Uint8Array(0), all, big, crypto.getRandomValues(new Uint8Array(4096))]) {
      const raw = serialise({ type: "update", update: encodeBytes(bytes) })
      const parsed = parseEditorMessage(raw)
      expect(parsed.ok).toBe(true)
      if (!parsed.ok || parsed.message.type !== "update") throw new Error("expected an update")
      expect(decodeBytes(parsed.message.update)).toEqual(bytes)
    }
  })

  it("rejects malformed messages instead of applying them", () => {
    expect(parseEditorMessage("not json").ok).toBe(false)
    expect(parseEditorMessage(JSON.stringify({ type: "update", update: "%%%" })).ok).toBe(false)
    expect(parseEditorMessage(JSON.stringify({ type: "unknown" })).ok).toBe(false)
    expect(parseNativeMessage(JSON.stringify({ type: "command", command: "rm -rf" })).ok).toBe(false)
    expect(parseNativeMessage(JSON.stringify({ type: "command", command: "bold" })).ok).toBe(true)
  })

  it("a Yjs update survives the trip byte for byte", async () => {
    const nativeDoc = new Y.Doc()
    const link = connect(nativeDoc)
    await settle()
    const seen: Uint8Array[] = []
    nativeDoc.on("update", (u: Uint8Array) => void seen.push(u))
    let sent: Uint8Array | null = null
    link.pageDoc.once("update", (u: Uint8Array) => void (sent = u))
    link.pageDoc.getText("t").insert(0, "héllo, wörld ✓")
    await settle()
    expect(sent).not.toBeNull()
    const last = link.toNative[link.toNative.length - 1]!
    const parsed = parseEditorMessage(last)
    if (!parsed.ok || parsed.message.type !== "update") throw new Error("expected an update")
    expect(decodeBytes(parsed.message.update)).toEqual(sent)
    expect(seen).toHaveLength(1)
    expect(text(nativeDoc)).toBe("héllo, wörld ✓")
  })
})

describe("editor bridge: phone store ↔ page", () => {
  it("the page starts with the stored note, and its edits land in the log and the outbox together", async () => {
    const store = makeStore()
    const noteId = newId()
    const first = openNoteDoc(store, noteId)
    await first.ready
    first.doc.getText("t").insert(0, "Stored line")
    await first.saved()
    first.close()

    const handle = openNoteDoc(store, noteId)
    await handle.ready
    const link = connect(handle.doc)
    await settle()
    expect(link.inits).toBe(1)
    expect(text(link.pageDoc)).toBe("Stored line")

    const before = await store.db.doc_updates.count()
    link.pageDoc.getText("t").insert(11, ", typed on the phone")
    await settle()
    await handle.saved()
    expect(text(handle.doc)).toBe("Stored line, typed on the phone")

    const log = await store.db.doc_updates.where("note_id").equals(noteId).sortBy("created_at")
    const outbox = await store.db.doc_outbox.where("note_id").equals(noteId).toArray()
    expect(log.length).toBe(before + 1)
    const newest = log[log.length - 1]!
    const queued = outbox.find((o) => o.id === newest.id)
    expect(queued).toBeDefined()
    expect(queued!.update).toEqual(newest.update)

    // The stored bytes rebuild the same note.
    const rebuilt = new Y.Doc()
    for (const row of log) Y.applyUpdate(rebuilt, row.update)
    expect(text(rebuilt)).toBe("Stored line, typed on the phone")
    link.native.close()
    handle.close()
  })

  it("writes nothing to the log when the outbox write fails (one transaction)", async () => {
    const store = makeStore()
    const noteId = newId()
    const handle = openNoteDoc(store, noteId)
    await handle.ready
    const link = connect(handle.doc)
    await settle()

    const failing = () => {
      throw new Error("disk full")
    }
    store.db.doc_outbox.hook("creating", failing)
    const errors: unknown[] = []
    const original = console.error
    console.error = (...args: unknown[]) => void errors.push(args)
    try {
      link.pageDoc.getText("t").insert(0, "lost")
      await settle()
      await handle.saved()
    } finally {
      console.error = original
      store.db.doc_outbox.hook("creating").unsubscribe(failing)
    }
    expect(errors.length).toBeGreaterThan(0)
    expect(await store.db.doc_updates.where("note_id").equals(noteId).count()).toBe(0)
    expect(await store.db.doc_outbox.where("note_id").equals(noteId).count()).toBe(0)
    link.native.close()
    handle.close()
  })

  it("does not echo: one page edit is one message to the phone and none back", async () => {
    const store = makeStore()
    const handle = openNoteDoc(store, newId())
    await handle.ready
    const link = connect(handle.doc)
    await settle()
    const toPage = link.toPage.length
    const toNative = link.toNative.length
    link.pageDoc.getText("t").insert(0, "x")
    await settle()
    expect(typesOf(link.toNative.slice(toNative))).toEqual(["update"])
    expect(link.toPage.length).toBe(toPage)
    link.native.close()
    handle.close()
  })

  it("synced edits from another device reach the open page", async () => {
    const store = makeStore()
    const noteId = newId()
    const handle = openNoteDoc(store, noteId)
    await handle.ready
    const link = connect(handle.doc)
    await settle()
    link.pageDoc.getText("t").insert(0, "phone")
    await settle()

    // The web app typed in the same note; the pull brings its update.
    const web = new Y.Doc()
    Y.applyUpdate(web, Y.encodeStateAsUpdate(handle.doc))
    web.getText("t").insert(0, "web + ")
    const update = Y.encodeStateAsUpdate(web, Y.encodeStateVector(handle.doc))
    await store.applyRemote([], [{ id: newId(), noteId, update: encodeBytes(update), serverVersion: 1 }], 1)
    await settle()
    expect(text(link.pageDoc)).toBe("web + phone")
    expect(text(handle.doc)).toBe("web + phone")
    link.native.close()
    handle.close()
  })

  it("a locked note stores only ciphertext while the page sees plain Yjs", async () => {
    const store = makeStore()
    const noteId = newId()
    const key = await crypto.subtle.importKey("raw", crypto.getRandomValues(new Uint8Array(32)), { name: "AES-GCM" }, false, ["encrypt", "decrypt"])
    const handle = openNoteDoc(store, noteId, key)
    await handle.ready
    const link = connect(handle.doc)
    await settle()
    link.pageDoc.getText("t").insert(0, "secret")
    await settle()
    await handle.saved()
    const [row] = await store.db.doc_updates.where("note_id").equals(noteId).toArray()
    const [queued] = await store.db.doc_outbox.where("note_id").equals(noteId).toArray()
    expect(isEncrypted(row!.update)).toBe(true)
    expect(isEncrypted(queued!.update)).toBe(true)
    const plain = await decryptBytes(key, row!.update)
    const check = new Y.Doc()
    Y.applyUpdate(check, plain)
    expect(text(check)).toBe("secret")
    link.native.close()
    handle.close()
  })

  it("a reloaded page gets the whole note again and keeps editing", async () => {
    const store = makeStore()
    const handle = openNoteDoc(store, newId())
    await handle.ready
    const link = connect(handle.doc)
    await settle()
    link.pageDoc.getText("t").insert(0, "before reload")
    await settle()
    link.reload()
    await settle()
    expect(text(link.pageDoc)).toBe("before reload")
    link.pageDoc.getText("t").insert(13, ", after")
    await settle()
    expect(text(handle.doc)).toBe("before reload, after")
    link.native.close()
    handle.close()
  })

  it("flush resolves only after earlier page edits are on the phone", async () => {
    const store = makeStore()
    const handle = openNoteDoc(store, newId())
    await handle.ready
    const link = connect(handle.doc)
    await settle()
    link.pageDoc.getText("t").insert(0, "last words")
    await link.native.flush()
    expect(text(handle.doc)).toBe("last words")
    link.native.close()
    handle.close()
  })

  it("passes commands and format state through", async () => {
    const states: EditorFormatState[] = []
    const link = connect(new Y.Doc(), { onState: (s) => void states.push(s) })
    await settle()
    link.native.command("bold")
    link.native.command("insertTable")
    const state: EditorFormatState = { heading: false, subheading: true, bold: true, italic: false, checklist: false, bulletList: false, orderedList: false, codeBlock: false, table: false, headerRow: false, empty: false }
    link.page.state(state)
    await settle()
    expect(link.commands).toEqual(["bold", "insertTable"])
    expect(states).toEqual([state])
  })
})
