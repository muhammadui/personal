import { newId } from "@personal/core"
import { afterEach, describe, expect, it } from "vitest"
import * as Y from "yjs"
import { SyncEngine } from "../sync/engine"
import { FakeSyncServer } from "../sync/fake-server"
import { docPlainText, loadDoc, openNoteDoc } from "../sync/note-docs"
import { watchNoteText } from "../sync/note-autosave"
import { lockNote } from "../sync/note-lock"
import { templateById } from "../view/note-templates"
import { addNote } from "./actions"
import { PersonalDb, deleteLocalData } from "./db"
import { addFolder, folderNoteCounts, moveNoteToFolder, notesInFolder } from "./folders"
import { notesList } from "./queries"
import { trashItems } from "./screen-queries"
import { buildSearchDocs, SearchIndex } from "./search"
import { Store } from "./store"
import { addTag, notesWithTag, tagNote, tagUseCounts } from "./tags"
import {
  copyDocContent,
  createNoteFromTemplate,
  fillFromBuiltIn,
  fillFromTemplate,
  isListedNote,
  renameTemplate,
  saveAsTemplate,
  userTemplates,
} from "./templates"

const cleanup: (() => Promise<void>)[] = []
afterEach(async () => {
  for (const c of cleanup.splice(0)) await c()
})

function device(server: FakeSyncServer, name: string) {
  const dbName = `${newId()}-${name}`
  const db = new PersonalDb(dbName)
  const store = new Store(db, name)
  const engine = new SyncEngine(store, { fetch: server.fetch, openSocket: () => null })
  cleanup.push(async () => {
    engine.stop()
    db.close()
    await deleteLocalData(dbName)
  })
  return { db, store, engine }
}

async function syncAll(...devices: { engine: SyncEngine }[]) {
  for (const d of devices) await d.engine.syncNow()
  for (const d of devices) await d.engine.syncNow()
}

/** A typed note: a paragraph per line, written through the open doc like the editor does. */
async function typedNote(store: Store, lines: string[]): Promise<string> {
  const id = await addNote(store)
  const open = openNoteDoc(store, id)
  await open.ready
  const frag = open.doc.getXmlFragment("default")
  Y.transact(open.doc, () => {
    frag.insert(
      0,
      lines.map((line) => {
        const p = new Y.XmlElement("paragraph")
        const t = new Y.XmlText()
        if (line.startsWith("**")) t.insert(0, line.slice(2), { bold: {} })
        else t.insert(0, line)
        p.insert(0, [t])
        return p
      }),
    )
  })
  await open.saved()
  open.close()
  await store.update("notes", id, { title: lines[0] ?? "", plain_text: lines.join("\n").replaceAll("**", "") })
  return id
}

async function textOf(store: Store, id: string): Promise<string> {
  const doc = await loadDoc(store, id)
  const text = docPlainText(doc)
  doc.destroy()
  return text
}

describe("templates (R0-7)", () => {
  it("saves a typed note as a template: a copy in its own doc, record and doc written together", async () => {
    const { store, db } = device(new FakeSyncServer(), "laptop")
    const noteId = await typedNote(store, ["Standup", "**Yesterday", "Today"])
    const before = { outbox: await db.outbox.count(), docs: await db.doc_outbox.count() }

    const saved = await saveAsTemplate(store, noteId, "  Standup notes ")
    expect(saved.ok).toBe(true)
    const templateId = saved.ok ? saved.value : ""
    const template = await db.notes.get(templateId)
    expect(template).toMatchObject({ title: "Standup notes", is_template: true, kind: "text", locked: false, folder_id: null, plain_text: "Standup\nYesterday\nToday" })
    expect(await textOf(store, templateId)).toBe("Standup\nYesterday\nToday")
    // One record mutation (with is_template) and one doc update, both queued.
    expect(await db.outbox.count()).toBe(before.outbox + 1)
    expect(await db.doc_outbox.count()).toBe(before.docs + 1)
    const mutation = (await db.outbox.toArray()).at(-1)!.mutation
    expect(mutation).toMatchObject({ table: "notes", recordId: templateId, fields: { is_template: true } })
    // Formatting is copied too.
    const doc = await loadDoc(store, templateId)
    expect((doc.getXmlFragment("default").get(1) as Y.XmlElement).toString()).toContain("<bold>Yesterday</bold>")
    doc.destroy()

    // Editing the note afterwards leaves the template as it was.
    const open = openNoteDoc(store, noteId)
    await open.ready
    const t = (open.doc.getXmlFragment("default").get(2) as Y.XmlElement).get(0) as Y.XmlText
    t.insert(t.length, " and tomorrow")
    await open.saved()
    open.close()
    expect(await textOf(store, noteId)).toContain("Today and tomorrow")
    expect(await textOf(store, templateId)).toBe("Standup\nYesterday\nToday")
  })

  it("hides templates from note lists, folders, tags, counts and search", async () => {
    const { store, db } = device(new FakeSyncServer(), "laptop")
    const work = await addFolder(store, "Work")
    const tag = await addTag(store, "weekly")
    const noteId = await typedNote(store, ["Weekly sync", "Agenda"])
    await moveNoteToFolder(store, noteId, work)
    await tagNote(store, noteId, tag)
    const saved = await saveAsTemplate(store, noteId, "Weekly sync")
    if (!saved.ok) throw new Error(saved.message)
    const templateId = saved.value
    // Even a template that somehow has a folder and a tag stays hidden.
    await moveNoteToFolder(store, templateId, work)
    await tagNote(store, templateId, tag)

    expect((await notesList(db)).map((n) => n.id)).toEqual([noteId])
    expect((await notesInFolder(db, work)).map((n) => n.id)).toEqual([noteId])
    expect((await notesWithTag(db, tag)).map((n) => n.id)).toEqual([noteId])
    expect((await folderNoteCounts(db)).get(work)).toBe(1)
    expect((await tagUseCounts(db)).get(tag)).toEqual({ notes: 1, tasks: 0 })
    const docs = await buildSearchDocs(db)
    expect(docs.filter((d) => d.kind === "note").map((d) => d.id)).toEqual([noteId])
    const index = new SearchIndex()
    index.load(docs)
    expect(index.search("weekly").map((h) => h.id)).toEqual([noteId])
    // …and listed as a template instead.
    expect((await userTemplates(db)).map((n) => n.id)).toEqual([templateId])
    expect(isListedNote((await db.notes.get(templateId))!)).toBe(false)
    expect(isListedNote((await db.notes.get(noteId))!)).toBe(true)
  })

  it("starts a new note from a template with fresh copies of its content", async () => {
    const { store, db } = device(new FakeSyncServer(), "laptop")
    const source = await typedNote(store, ["Retro", "What went well"])
    const saved = await saveAsTemplate(store, source, "Retro")
    if (!saved.ok) throw new Error(saved.message)
    const work = await addFolder(store, "Work")

    const made = await createNoteFromTemplate(store, saved.value, work)
    if (!made.ok) throw new Error(made.message)
    const note = await db.notes.get(made.value)
    expect(note).toMatchObject({ title: "Retro", plain_text: "Retro\nWhat went well", folder_id: work, locked: false })
    expect(note?.is_template).toBeUndefined()
    expect(await textOf(store, made.value)).toBe("Retro\nWhat went well")
    expect((await notesList(db)).map((n) => n.id).sort()).toEqual([source, made.value].sort())

    // The copy is new Yjs items: none of the template's item ids appear in the note's doc.
    const tDoc = await loadDoc(store, saved.value)
    const nDoc = await loadDoc(store, made.value)
    const clients = (d: Y.Doc) => [...Y.decodeStateVector(Y.encodeStateVector(d)).keys()]
    expect(clients(nDoc).some((c) => clients(tDoc).includes(c))).toBe(false)
    tDoc.destroy()
    nDoc.destroy()

    // Two notes from the same template are independent.
    const again = await createNoteFromTemplate(store, saved.value)
    if (!again.ok) throw new Error(again.message)
    expect(await textOf(store, again.value)).toBe("Retro\nWhat went well")
    expect(again.value).not.toBe(made.value)
  })

  it("fills an open, empty note from a template; the open doc saves it like typing", async () => {
    const { store, db } = device(new FakeSyncServer(), "laptop")
    const source = await typedNote(store, ["Plan", "Step one"])
    const saved = await saveAsTemplate(store, source, "Plan")
    if (!saved.ok) throw new Error(saved.message)

    const noteId = await addNote(store)
    const open = openNoteDoc(store, noteId)
    await open.ready
    const autosave = watchNoteText(store, noteId, open.doc)
    // An emptied note can hold an empty paragraph; the template replaces it.
    Y.transact(open.doc, () => open.doc.getXmlFragment("default").insert(0, [new Y.XmlElement("paragraph")]))
    await open.saved()
    const pending = await db.doc_outbox.where("note_id").equals(noteId).count()

    expect(await fillFromTemplate(store, saved.value, open.doc)).toEqual({ ok: true, value: undefined })
    await open.saved()
    await autosave.close()
    expect(await db.doc_outbox.where("note_id").equals(noteId).count()).toBe(pending + 1)
    expect(open.doc.getXmlFragment("default").length).toBe(2)
    open.close()
    expect(await textOf(store, noteId)).toBe("Plan\nStep one")
    expect((await db.notes.get(noteId))?.title).toBe("Plan")

    // A note with text is never overwritten.
    const busy = openNoteDoc(store, source)
    await busy.ready
    expect(await fillFromTemplate(store, saved.value, busy.doc)).toMatchObject({ ok: false, error: "not_empty" })
    busy.close()
  })

  it("writes a built-in template into an empty doc the way the editor stores it", async () => {
    const doc = new Y.Doc()
    const content = templateById("meeting").build(new Date("2026-11-28T09:00:00Z"), "Africa/Lagos")!
    expect(fillFromBuiltIn(doc, content)).toEqual({ ok: true, value: undefined })
    const frag = doc.getXmlFragment("default")
    expect(frag.toArray().map((n) => (n as Y.XmlElement).nodeName)).toEqual(content.content!.map((n) => n.type))
    expect((frag.get(1) as Y.XmlElement).getAttribute("level")).toBe(2)
    expect(docPlainText(doc).split("\n")[0]).toBe("Meeting, 28 November")
    expect(fillFromBuiltIn(doc, content)).toMatchObject({ ok: false, error: "not_empty" })
  })

  it("copies content between docs as new items, appended at the end", () => {
    const a = new Y.Doc()
    const b = new Y.Doc()
    const para = (s: string) => {
      const p = new Y.XmlElement("paragraph")
      const t = new Y.XmlText()
      t.insert(0, s)
      p.insert(0, [t])
      return p
    }
    a.getXmlFragment("default").insert(0, [para("one"), para("two")])
    b.getXmlFragment("default").insert(0, [para("zero")])
    copyDocContent(a, b)
    expect(docPlainText(b)).toBe("zero\none\ntwo")
    copyDocContent(a, b)
    expect(docPlainText(b)).toBe("zero\none\ntwo\none\ntwo")
  })

  it("refuses locked notes, notebooks and blank names; a template can't be locked", async () => {
    const { store, db } = device(new FakeSyncServer(), "laptop")
    const noteId = await typedNote(store, ["Secret"])
    expect(await saveAsTemplate(store, noteId, "   ")).toMatchObject({ ok: false, error: "empty_name" })
    const saved = await saveAsTemplate(store, noteId, "Open copy")
    if (!saved.ok) throw new Error(saved.message)
    await expect(lockNote(store, (await db.notes.get(saved.value))!, "123456")).rejects.toThrow("Templates can't be locked")
    expect(await saveAsTemplate(store, saved.value, "Copy of a copy")).toMatchObject({ ok: false, error: "is_template" })

    await lockNote(store, (await db.notes.get(noteId))!, "123456")
    const count = await db.notes.count()
    expect(await saveAsTemplate(store, noteId, "Leak")).toMatchObject({ ok: false, error: "locked" })
    expect(await db.notes.count()).toBe(count)

    const notebook = await store.create("notes", { folder_id: null, title: "Sketches", plain_text: null, colour: null, pinned: false, favourite: false, locked: false, kind: "notebook" })
    expect(await saveAsTemplate(store, notebook, "Sketch")).toMatchObject({ ok: false, error: "not_text" })
  })

  it("renames and deletes templates; a deleted one shows in Trash as a template", async () => {
    const { store, db } = device(new FakeSyncServer(), "laptop")
    const saved = await saveAsTemplate(store, await typedNote(store, ["Daily", "Focus"]), "Daily")
    if (!saved.ok) throw new Error(saved.message)
    expect(await renameTemplate(store, saved.value, " Morning pages ")).toEqual({ ok: true, value: undefined })
    expect((await userTemplates(db)).map((t) => t.title)).toEqual(["Morning pages"])
    expect(await renameTemplate(store, saved.value, "")).toMatchObject({ ok: false, error: "empty_name" })

    // Editing a template's text (on a device that opens it) keeps its name.
    const open = openNoteDoc(store, saved.value)
    await open.ready
    const autosave = watchNoteText(store, saved.value, open.doc)
    const t = (open.doc.getXmlFragment("default").get(0) as Y.XmlElement).get(0) as Y.XmlText
    t.insert(0, "My ")
    await open.saved()
    await autosave.flush()
    await autosave.close()
    open.close()
    expect(await db.notes.get(saved.value)).toMatchObject({ title: "Morning pages", plain_text: "My Daily\nFocus" })

    await store.remove("notes", saved.value)
    expect(await userTemplates(db)).toEqual([])
    expect(await createNoteFromTemplate(store, saved.value)).toMatchObject({ ok: false, error: "not_found" })
    expect((await trashItems(db)).find((i) => i.id === saved.value)?.title).toBe("Morning pages (template)")
  })

  it("syncs: a template saved on one device makes a new note on another", async () => {
    const server = new FakeSyncServer()
    const laptop = device(server, "laptop")
    const phone = device(server, "phone")
    const saved = await saveAsTemplate(laptop.store, await typedNote(laptop.store, ["Interview", "Questions"]), "Interview")
    if (!saved.ok) throw new Error(saved.message)
    await syncAll(laptop, phone)

    expect((await userTemplates(phone.db)).map((t) => t.title)).toEqual(["Interview"])
    expect((await notesList(phone.db)).map((n) => n.title)).toEqual(["Interview"]) // the source note, not the template
    const made = await createNoteFromTemplate(phone.store, saved.value)
    if (!made.ok) throw new Error(made.message)
    await syncAll(phone, laptop)
    expect(await textOf(laptop.store, made.value)).toBe("Interview\nQuestions")
    expect((await notesList(laptop.db)).length).toBe(2)
  })
})
