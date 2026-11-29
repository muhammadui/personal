import { newId } from "@personal/core"
import { afterEach, describe, expect, it } from "vitest"
import * as Y from "yjs"
import { PersonalDb, deleteLocalData } from "../data/db"
import { Store } from "../data/store"
import type { Timers } from "../platform"
import { watchNoteText } from "./note-autosave"

const cleanup: (() => Promise<void> | void)[] = []
afterEach(async () => {
  for (const c of cleanup.splice(0)) await c()
})

function makeStore() {
  const name = `autosave-${newId()}`
  const db = new PersonalDb(name)
  cleanup.push(async () => {
    db.close()
    await deleteLocalData(name)
  })
  return new Store(db, "phone")
}

/** Timers that only fire when the test says so. */
function manualTimers() {
  const due = new Map<number, () => void>()
  let next = 1
  const timers: Timers = {
    setTimeout: (fn) => {
      const id = next++
      due.set(id, fn)
      return id
    },
    clearTimeout: (h) => void due.delete(h as number),
    setInterval: () => 0,
    clearInterval: () => undefined,
  }
  return {
    timers,
    pending: () => due.size,
    runAll: () => {
      const fns = [...due.values()]
      due.clear()
      for (const fn of fns) fn()
    },
  }
}

const settle = () => new Promise((r) => setTimeout(r, 20))

function paragraph(doc: Y.Doc, value: string) {
  const p = new Y.XmlElement("paragraph")
  p.insert(0, [new Y.XmlText(value)])
  doc.getXmlFragment("default").push([p])
}

describe("watchNoteText", () => {
  it("writes the first line as the title and the body as plain text after a pause", async () => {
    const store = makeStore()
    const noteId = await store.create("notes", { title: "", plain_text: "", folder_id: null, pinned: false, favourite: false, locked: false })
    const doc = new Y.Doc()
    const clock = manualTimers()
    const autosave = watchNoteText(store, noteId, doc, clock.timers)
    paragraph(doc, "Groceries")
    paragraph(doc, "Milk and bread")
    expect((await store.db.notes.get(noteId))?.title).toBe("")
    clock.runAll()
    await settle()
    const note = await store.db.notes.get(noteId)
    expect(note?.title).toBe("Groceries")
    expect(note?.plain_text).toBe("Groceries\nMilk and bread")
    await autosave.close()
  })

  it("never writes plain text for a locked note", async () => {
    const store = makeStore()
    const noteId = await store.create("notes", { title: "", plain_text: "", folder_id: null, pinned: false, favourite: false, locked: true })
    const doc = new Y.Doc()
    const autosave = watchNoteText(store, noteId, doc, manualTimers().timers)
    paragraph(doc, "PINs")
    paragraph(doc, "1234")
    await autosave.flush()
    const note = await store.db.notes.get(noteId)
    expect(note?.title).toBe("PINs")
    expect(note?.plain_text).toBe("")
    await autosave.close()
  })

  it("ignores synced edits and saves a waiting edit on close", async () => {
    const store = makeStore()
    const noteId = await store.create("notes", { title: "", plain_text: "", folder_id: null, pinned: false, favourite: false, locked: false })
    const doc = new Y.Doc()
    const clock = manualTimers()
    const autosave = watchNoteText(store, noteId, doc, clock.timers)
    const other = new Y.Doc()
    paragraph(other, "From the laptop")
    Y.applyUpdate(doc, Y.encodeStateAsUpdate(other), "remote")
    expect(clock.pending()).toBe(0)
    paragraph(doc, "and the phone")
    await autosave.close()
    expect((await store.db.notes.get(noteId))?.title).toBe("From the laptop")
  })
})
