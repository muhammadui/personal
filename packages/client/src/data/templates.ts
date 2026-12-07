import { err, newId, ok, type Result } from "@personal/core"
import * as Y from "yjs"
import { docPlainText, loadDoc } from "../sync/note-docs"
import { MAX_PLAIN_TEXT } from "../sync/note-autosave"
import { firstLine } from "../view/format"
import type { PmNode } from "../view/note-templates"
import type { PersonalDb, Stored } from "./db"
import type { Store } from "./store"

/**
 * The owner's own note templates (R0-7, docs/data-model.md). A template is a note record with
 * `is_template: true` and its own Yjs doc, like any note, so it syncs with no new table. It is
 * hidden from note lists, folders, tags and search. Saving a note as a template copies the
 * note's content into a new doc; starting a note from a template copies the template's content
 * into the note's doc. Copies are fresh Yjs items (`clone`), so the note and the template never
 * share history and editing one never touches the other. Locked notes cannot be templates.
 */

/** The Yjs field the note editor binds to (TipTap Collaboration `field`). */
const FIELD = "default"
/** Transaction origin for content copied from a template. Not "remote", so an open note saves it. */
export const TEMPLATE_ORIGIN = "template"
export const MAX_TEMPLATE_NAME = 200

export type TemplateError = "not_found" | "locked" | "not_text" | "is_template" | "empty_name" | "not_empty"

/** True for the owner's own templates. Checked on the raw record (older rows have no field). */
export function isTemplate(note: { is_template?: boolean | null }): boolean {
  return note.is_template === true
}

/** A note that shows in note lists, folders, tags, counts and search: live and not a template. */
export function isListedNote(note: { deleted_at?: string | null; is_template?: boolean | null }): boolean {
  return !note.deleted_at && !isTemplate(note)
}

/** The live templates, by name. */
export async function userTemplates(db: PersonalDb): Promise<Stored<"notes">[]> {
  const all = (await db.notes.toArray()).filter((n) => isTemplate(n) && !n.deleted_at)
  return all.sort((a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: "base" }) || a.id.localeCompare(b.id))
}

/** Append fresh copies of `from`'s note content to the end of `to`'s (one Yjs transaction). */
export function copyDocContent(from: Y.Doc, to: Y.Doc, origin: unknown = TEMPLATE_ORIGIN): void {
  const source = from.getXmlFragment(FIELD)
  const target = to.getXmlFragment(FIELD)
  const copies = source.toArray().map((n) => n.clone() as Y.XmlElement | Y.XmlText)
  if (copies.length === 0) return
  Y.transact(to, () => target.insert(target.length, copies), origin)
}

/**
 * ProseMirror JSON as Yjs types, the way the editor's Yjs binding (y-prosemirror) stores it: a
 * node is an XmlElement named by its type with its non-null attrs as attributes; runs of text are
 * one XmlText, marks as formatting attributes.
 */
export function pmToYXml(node: PmNode): Y.XmlElement {
  const el = new Y.XmlElement(node.type)
  for (const [k, v] of Object.entries(node.attrs ?? {})) {
    if (v !== null && v !== undefined) el.setAttribute(k, v as string)
  }
  const children: (Y.XmlElement | Y.XmlText)[] = []
  let run: PmNode[] = []
  const flush = () => {
    if (run.length === 0) return
    const text = new Y.XmlText()
    const delta = run.map((t) => {
      const attributes = Object.fromEntries((t.marks ?? []).map((m) => [m.type, m.attrs ?? {}]))
      return Object.keys(attributes).length ? { insert: t.text ?? "", attributes } : { insert: t.text ?? "" }
    })
    text.applyDelta(delta)
    children.push(text)
    run = []
  }
  for (const child of node.content ?? []) {
    if (child.type === "text") run.push(child)
    else {
      flush()
      children.push(pmToYXml(child))
    }
  }
  flush()
  if (children.length) el.insert(0, children)
  return el
}

/** Write a built-in template (ProseMirror JSON for the whole doc) into an open, empty note doc. */
export function fillFromBuiltIn(doc: Y.Doc, content: PmNode): Result<void, TemplateError> {
  const target = doc.getXmlFragment(FIELD)
  if (docPlainText(doc) !== "") return err("not_empty", "The note already has text.")
  const blocks = (content.content ?? []).map(pmToYXml)
  Y.transact(
    doc,
    () => {
      if (target.length) target.delete(0, target.length)
      target.insert(0, blocks)
    },
    TEMPLATE_ORIGIN,
  )
  return ok(undefined)
}

/**
 * Copy a template's content into an open, empty note doc (the one the editor shows). The open
 * doc saves the copy to the note's log and outbox like typing.
 */
export async function fillFromTemplate(store: Store, templateId: string, doc: Y.Doc): Promise<Result<void, TemplateError>> {
  const template = await store.db.notes.get(templateId)
  if (!template || template.deleted_at || !isTemplate(template)) return err("not_found", "That template was deleted.")
  if (docPlainText(doc) !== "") return err("not_empty", "The note already has text.")
  const source = await loadDoc(store, templateId)
  try {
    const target = doc.getXmlFragment(FIELD)
    // An emptied note may still hold empty paragraphs; the template replaces them (one update).
    Y.transact(
      doc,
      () => {
        if (target.length) target.delete(0, target.length)
        copyDocContent(source, doc)
      },
      TEMPLATE_ORIGIN,
    )
  } finally {
    source.destroy()
  }
  return ok(undefined)
}

/**
 * Create a note (or template) whose doc starts as a copy of `source`, writing the record and its
 * first doc update in ONE Dexie transaction (CLAUDE.md rule 2): either both exist or neither.
 */
async function createWithCopy(store: Store, source: Y.Doc, fields: { title: string; folder_id: string | null; is_template: boolean }): Promise<string> {
  const copy = new Y.Doc()
  try {
    copyDocContent(source, copy)
    const update = Y.encodeStateAsUpdate(copy)
    const plain = docPlainText(copy).slice(0, MAX_PLAIN_TEXT)
    const id = newId()
    const { db } = store
    await db.transaction("rw", [db.notes, db.outbox, db.sync_state, db.doc_updates, db.doc_outbox], async () => {
      await store.writeDocUpdate(id, update)
      await store.create(
        "notes",
        {
          folder_id: fields.folder_id,
          title: fields.title,
          plain_text: plain,
          colour: null,
          pinned: false,
          favourite: false,
          locked: false,
          last_opened_at: new Date().toISOString(),
          ...(fields.is_template ? { is_template: true, kind: "text" as const } : {}),
        },
        id,
      )
    })
    return id
  } finally {
    copy.destroy()
  }
}

/**
 * "Save as template": a new template named `name` holding a copy of the note's content. The note
 * itself is unchanged. Refused for locked notes (their text must never leave the encrypted log),
 * notebooks and whiteboards (typed notes only), and templates themselves.
 */
export async function saveAsTemplate(store: Store, noteId: string, name: string): Promise<Result<string, TemplateError>> {
  const clean = name.trim().slice(0, MAX_TEMPLATE_NAME)
  if (!clean) return err("empty_name", "Give the template a name.")
  const note = await store.db.notes.get(noteId)
  if (!note || note.deleted_at) return err("not_found", "That note was deleted.")
  if (note.locked) return err("locked", "Locked notes can't be templates.")
  if (note.kind && note.kind !== "text") return err("not_text", "Only typed notes can be templates.")
  if (isTemplate(note)) return err("is_template", "This is already a template.")
  const source = await loadDoc(store, noteId)
  try {
    return ok(await createWithCopy(store, source, { title: clean, folder_id: null, is_template: true }))
  } finally {
    source.destroy()
  }
}

/** A new note (in `folderId`, or none) whose content is a copy of the template's. */
export async function createNoteFromTemplate(store: Store, templateId: string, folderId: string | null = null): Promise<Result<string, TemplateError>> {
  const template = await store.db.notes.get(templateId)
  if (!template || template.deleted_at || !isTemplate(template)) return err("not_found", "That template was deleted.")
  const source = await loadDoc(store, templateId)
  try {
    const title = firstLine(docPlainText(source))
    return ok(await createWithCopy(store, source, { title, folder_id: folderId, is_template: false }))
  } finally {
    source.destroy()
  }
}

/** Rename a template. Its name is its record's title (a template's text never rewrites it). */
export async function renameTemplate(store: Store, templateId: string, name: string): Promise<Result<void, TemplateError>> {
  const clean = name.trim().slice(0, MAX_TEMPLATE_NAME)
  if (!clean) return err("empty_name", "Give the template a name.")
  const template = await store.db.notes.get(templateId)
  if (!template || template.deleted_at || !isTemplate(template)) return err("not_found", "That template was deleted.")
  await store.update("notes", templateId, { title: clean })
  return ok(undefined)
}
