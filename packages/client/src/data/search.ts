import { compareRanked } from "@personal/core"
import MiniSearch from "minisearch"
import type { PersonalDb } from "./db"
import { isListedNote } from "./templates"

/**
 * Offline full-text search over note titles and text, task titles and notes, and tags
 * (docs/sync.md "Local store"). Notebook pages are indexed under their notebook: one hit per
 * notebook, with the first matching page (docs/plans/notebooks-data-model.md 7.5). The index lives in memory: it is rebuilt from IndexedDB on
 * start and refreshed whenever notes, tasks or tags change.
 */
export type SearchDoc = {
  key: string
  kind: "note" | "task"
  id: string
  title: string
  text: string
  tags: string
  done: boolean
  /** Notebooks only: each live page's id and its searchable text, in page order. */
  pages?: { id: string; text: string }[]
}

export type SearchHit = {
  kind: "note" | "task"
  id: string
  title: string
  snippet: string
  done: boolean
  score: number
  /** For a notebook hit: the first page whose text matches. */
  pageId?: string
}

function createIndex() {
  return new MiniSearch<SearchDoc>({
    idField: "key",
    fields: ["title", "text", "tags"],
    storeFields: ["kind", "id", "title", "text", "done", "pages"],
    searchOptions: { boost: { title: 3, tags: 2 }, prefix: true, fuzzy: 0.2, combineWith: "AND" },
  })
}

export async function buildSearchDocs(db: PersonalDb): Promise<SearchDoc[]> {
  const [notes, tasks, tags, noteTags, taskTags, pages] = await Promise.all([
    db.notes.toArray(),
    db.tasks.toArray(),
    db.tags.toArray(),
    db.note_tags.toArray(),
    db.task_tags.toArray(),
    db.note_pages.toArray(),
  ])
  const pagesByNote = new Map<string, typeof pages>()
  for (const p of pages) {
    if (p.deleted_at) continue
    pagesByNote.set(p.note_id, [...(pagesByNote.get(p.note_id) ?? []), p])
  }
  const tagName = new Map(tags.filter((t) => !t.deleted_at).map((t) => [t.id, t.name]))
  const tagsFor = (links: { tag_id: string; deleted_at?: string | null }[]) =>
    links.filter((l) => !l.deleted_at).map((l) => tagName.get(l.tag_id)).filter(Boolean).join(" ")
  const docs: SearchDoc[] = []
  for (const n of notes) {
    // Templates (R0-7) are not notes the owner searches for; they are picked from the template list.
    if (!isListedNote(n)) continue
    if (n.kind === "notebook" || n.kind === "whiteboard") {
      // Locked notebooks keep page titles and search_text blank, and are never indexed by content.
      const pageTexts = n.locked
        ? []
        : (pagesByNote.get(n.id) ?? []).sort(compareRanked).map((p) => ({ id: p.id, text: [p.title, p.search_text].filter(Boolean).join("\n") }))
      docs.push({
        key: "note:" + n.id,
        kind: "note",
        id: n.id,
        title: n.title || "Untitled",
        text: pageTexts.map((p) => p.text).filter(Boolean).join("\n"),
        tags: tagsFor(noteTags.filter((l) => l.note_id === n.id)),
        done: false,
        pages: pageTexts,
      })
      continue
    }
    docs.push({
      key: `note:${n.id}`,
      kind: "note",
      id: n.id,
      title: n.title || "Untitled",
      // Locked notes keep plain_text empty, so their content never enters the index.
      text: n.locked ? "" : (n.plain_text ?? ""),
      tags: tagsFor(noteTags.filter((l) => l.note_id === n.id)),
      done: false,
    })
  }
  for (const t of tasks) {
    if (t.deleted_at) continue
    docs.push({
      key: `task:${t.id}`,
      kind: "task",
      id: t.id,
      title: t.title,
      text: t.notes ?? "",
      tags: tagsFor(taskTags.filter((l) => l.task_id === t.id)),
      done: t.status === "done",
    })
  }
  return docs
}

function snippet(text: string, query: string): string {
  const flat = text.replace(/\s+/g, " ").trim()
  if (!flat) return ""
  const first = query.trim().split(/\s+/)[0]?.toLowerCase() ?? ""
  const at = first ? flat.toLowerCase().indexOf(first) : -1
  const start = Math.max(0, at - 40)
  const out = flat.slice(start, start + 140)
  return (start > 0 ? "…" : "") + out + (start + 140 < flat.length ? "…" : "")
}

export class SearchIndex {
  private index = createIndex()

  load(docs: SearchDoc[]): void {
    this.index = createIndex()
    this.index.addAll(docs)
  }

  search(query: string, limit = 30): SearchHit[] {
    if (!query.trim()) return []
    return this.index
      .search(query)
      .slice(0, limit)
      .map((r) => {
        const hit: SearchHit = {
          kind: r.kind as "note" | "task",
          id: r.id as string,
          title: r.title as string,
          snippet: snippet((r.text as string) ?? "", query),
          done: Boolean(r.done),
          score: r.score,
        }
        const pages = r.pages as SearchDoc["pages"]
        if (pages && pages.length > 0) {
          const terms = query.toLowerCase().trim().split(/\s+/)
          const page = pages.find((p) => terms.some((t) => p.text.toLowerCase().includes(t))) ?? pages[0]
          if (page) {
            hit.pageId = page.id
            hit.snippet = snippet(page.text, query) || hit.snippet
          }
        }
        return hit
      })
  }
}
