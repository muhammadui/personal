import { bytesToBase64, SYNCED_TABLES } from "@personal/core"
import * as Y from "yjs"
import type { Store } from "./store"
import { isEncrypted } from "../sync/note-crypto"

/**
 * Export everything on this device (docs/security.md "Account controls"). Built entirely from
 * local data, so it works offline. One JSON file: every record plus each note body as
 * Markdown-ish plain text. Locked notes are exported as ciphertext markers, never decrypted.
 * Notebook pages are exported as their raw Yjs doc state (base64; the page's ink, items and
 * meta), so a backup keeps the ink exactly; pages of a locked notebook are not decrypted.
 */
export type ExportFile = {
  app: "personal"
  version: 1
  exported_at: string
  records: Record<string, unknown[]>
  note_bodies: { note_id: string; title: string; text: string | null; locked: boolean }[]
  /** One entry per notebook page: `state` is the page doc's Yjs state (base64), null if locked. */
  page_docs: { page_id: string; note_id: string; state: string | null; locked: boolean }[]
}

function fragmentToText(doc: Y.Doc): string {
  const lines: string[] = []
  const walk = (node: Y.XmlElement | Y.XmlText | Y.XmlFragment, depth = 0) => {
    if (node instanceof Y.XmlText) return
    for (const child of node.toArray()) {
      if (child instanceof Y.XmlText) continue
      const el = child as Y.XmlElement
      const text = el
        .toArray()
        .filter((c): c is Y.XmlText => c instanceof Y.XmlText)
        .map((t) => t.toString().replace(/<[^>]+>/g, ""))
        .join("")
      const level = Number(el.getAttribute("level") ?? 1)
      if (el.nodeName === "heading") lines.push(`${"#".repeat(Math.min(6, Math.max(1, level)))} ${text}`)
      else if (el.nodeName === "paragraph") lines.push(depth > 0 ? text : text)
      else if (el.nodeName === "listItem") lines.push(`- ${text}`)
      else if (el.nodeName === "taskItem") lines.push(`- [${el.getAttribute("checked") ? "x" : " "}] ${text}`)
      else if (el.nodeName === "codeBlock") lines.push("```", text, "```")
      walk(el, depth + 1)
    }
  }
  walk(doc.getXmlFragment("default"))
  return lines.filter((l, i, a) => !(l === "" && a[i - 1] === "")).join("\n")
}

export async function buildExport(store: Store): Promise<ExportFile> {
  const records: Record<string, unknown[]> = {}
  for (const table of SYNCED_TABLES) {
    records[table] = (await store.db.recordTable(table).toArray()).map(({ _hlc: _ignored, ...rest }) => rest)
  }
  const notes = await store.db.notes.toArray()
  const note_bodies: ExportFile["note_bodies"] = []
  for (const n of notes) {
    if (n.deleted_at || n.kind === "notebook" || n.kind === "whiteboard") continue
    const rows = await store.db.doc_updates.where("note_id").equals(n.id).toArray()
    if (n.locked || rows.some((r) => isEncrypted(r.update))) {
      note_bodies.push({ note_id: n.id, title: n.title, text: null, locked: true })
      continue
    }
    const doc = new Y.Doc()
    for (const r of rows) Y.applyUpdate(doc, r.update)
    note_bodies.push({ note_id: n.id, title: n.title, text: fragmentToText(doc), locked: false })
  }
  const notesById = new Map(notes.map((n) => [n.id, n]))
  const page_docs: ExportFile["page_docs"] = []
  for (const page of await store.db.note_pages.toArray()) {
    const notebook = notesById.get(page.note_id)
    if (page.deleted_at || !notebook || notebook.deleted_at) continue
    const rows = await store.db.doc_updates.where("note_id").equals(page.id).sortBy("created_at")
    if (notebook.locked || rows.some((r) => isEncrypted(r.update))) {
      page_docs.push({ page_id: page.id, note_id: page.note_id, state: null, locked: true })
      continue
    }
    const doc = new Y.Doc()
    Y.transact(doc, () => {
      for (const r of rows) Y.applyUpdate(doc, r.update)
    })
    page_docs.push({ page_id: page.id, note_id: page.note_id, state: bytesToBase64(Y.encodeStateAsUpdate(doc)), locked: false })
    doc.destroy()
  }
  return { app: "personal", version: 1, exported_at: new Date().toISOString(), records, note_bodies, page_docs }
}
