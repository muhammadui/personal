import type * as Y from "yjs"
import type { Store } from "../data/store"
import { deriveSearchText, pageMaps, PAGE_LOCAL } from "./page-doc"

/**
 * Keep a page's derived search text up to date (plan 7.5). `deriveSearchText` is a pure function
 * of the merged page doc, so devices that derive after syncing write the same value and the
 * record converges. While the notebook is locked the text goes into the encrypted page doc's
 * `meta` and the record stays blank. Returns true when something was written.
 */
export async function refreshPageSearchText(store: Store, pageId: string, doc: Y.Doc): Promise<boolean> {
  const page = await store.db.note_pages.get(pageId)
  if (!page) return false
  const note = await store.db.notes.get(page.note_id)
  const text = deriveSearchText(doc)
  if (note?.locked) {
    const { meta } = pageMaps(doc)
    if ((meta.get("search_text") ?? "") === text) return false
    doc.transact(() => meta.set("search_text", text), PAGE_LOCAL)
    return true
  }
  if ((page.search_text ?? "") === text) return false
  await store.update("note_pages", pageId, { search_text: text })
  return true
}
