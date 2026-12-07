import { compareRanked, err, ok, rankBetween, spreadRanks, type NotePage, type Result } from "@personal/core"
import type * as Y from "yjs"
import type { PageCacheRow, Stored } from "../data/db"
import type { Store } from "../data/store"
import { openDoc, type OpenDoc } from "../sync/note-docs"
import { pageMaps, PAGE_LOCAL } from "./page-doc"
import { applyTemplate, templateSize, type WhiteboardTemplateId } from "./templates"

/**
 * Notebooks and whiteboards (docs/plans/notebooks-data-model.md): a `notes` record with a kind
 * and a cover, plus one `note_pages` record per page. Every operation here is an ordinary Store
 * write (record + outbox in one transaction). Page content lives in the page's own Yjs doc.
 */

export type Paper = NotePage["paper"]
export type NotebookKind = "notebook" | "whiteboard"
export type PageSize = { width_pt: number; height_pt: number }

/** Default page size: A4 portrait, in PDF points. */
export const A4: PageSize = { width_pt: 595.28, height_pt: 841.89 }
export const PAGE_SIZES = {
  a4: A4,
  a4_landscape: { width_pt: 841.89, height_pt: 595.28 },
  a5: { width_pt: 419.53, height_pt: 595.28 },
  letter: { width_pt: 612, height_pt: 792 },
} as const

export type NewNotebook = {
  kind?: NotebookKind
  title?: string
  folderId?: string | null
  cover?: string | null
  paper?: Paper
  size?: PageSize
}

export type PageStyle = { paper?: Paper; paper_spacing_pt?: number | null; paper_colour?: string | null; size?: PageSize }

export type NotebookError = "not_found" | "whiteboard" | "locked"

/** Is this note a notebook or whiteboard (rather than a text note)? */
export function isNotebook(note: { kind?: unknown } | undefined): boolean {
  return note?.kind === "notebook" || note?.kind === "whiteboard"
}

/** Create a notebook (with one first page) or a whiteboard (one endless page). */
export async function createNotebook(store: Store, opts: NewNotebook = {}): Promise<{ noteId: string; pageId: string }> {
  const kind = opts.kind ?? "notebook"
  const noteId = await store.create("notes", {
    folder_id: opts.folderId ?? null,
    title: opts.title ?? "",
    plain_text: null,
    colour: null,
    pinned: false,
    favourite: false,
    locked: false,
    kind,
    cover: opts.cover ?? (kind === "notebook" ? "cover-navy" : null),
  })
  const size = kind === "whiteboard" ? null : (opts.size ?? A4)
  const pageId = await store.create("note_pages", {
    note_id: noteId,
    rank: spreadRanks(1)[0] as string,
    width_pt: size?.width_pt ?? null,
    height_pt: size?.height_pt ?? null,
    paper: opts.paper ?? (kind === "whiteboard" ? "blank" : "lined"),
    bookmarked: false,
  })
  return { noteId, pageId }
}

/**
 * Create a whiteboard and lay out a template on it (R1-8). The template is written through the
 * page's Yjs doc like any drawing (log and outbox in one transaction), centred on the origin,
 * which is where a new board first opens.
 */
export async function createWhiteboard(store: Store, opts: Omit<NewNotebook, "kind" | "paper" | "size" | "cover"> & { template?: WhiteboardTemplateId } = {}): Promise<{ noteId: string; pageId: string }> {
  const made = await createNotebook(store, { ...opts, kind: "whiteboard" })
  const template = opts.template ?? "blank"
  if (template === "blank") return made
  const open = openPageDoc(store, made.pageId)
  try {
    await open.ready
    const size = templateSize(template)
    applyTemplate(open.doc, template, { x: -Math.round((size.w * 20) / 2), y: -Math.round((size.h * 20) / 2) })
    await open.saved()
  } finally {
    open.close()
  }
  return made
}

/** Pages of a notebook in order (rank, then id). Trashed pages only with `includeDeleted`. */
export async function listPages(store: Store, noteId: string, includeDeleted = false): Promise<Stored<"note_pages">[]> {
  const pages = await store.db.note_pages.where("note_id").equals(noteId).toArray()
  return pages.filter((p) => includeDeleted || !p.deleted_at).sort(compareRanked)
}

/** Re-space every live page's rank (when two neighbours leave no room between them). */
async function respace(store: Store, pages: Stored<"note_pages">[]): Promise<string[]> {
  const ranks = spreadRanks(pages.length)
  for (const [i, p] of pages.entries()) if (p.rank !== ranks[i]) await store.update("note_pages", p.id, { rank: ranks[i] as string })
  return ranks
}

/** A rank for a page placed right after `afterId` (null = first) among `pages` (in order, without it). */
async function rankAfter(store: Store, pages: Stored<"note_pages">[], afterId: string | null): Promise<Result<string, NotebookError>> {
  const at = afterId === null ? 0 : pages.findIndex((p) => p.id === afterId) + 1
  if (afterId !== null && at === 0) return err("not_found", "That page is not in this notebook")
  const r = rankBetween(pages[at - 1]?.rank ?? null, pages[at]?.rank ?? null)
  if (r !== null) return ok(r)
  const ranks = await respace(store, pages)
  return ok(rankBetween(ranks[at - 1] ?? null, ranks[at] ?? null) as string)
}

async function notebookOf(store: Store, noteId: string): Promise<Result<Stored<"notes">, NotebookError>> {
  const note = await store.db.notes.get(noteId)
  if (!note || !isNotebook(note)) return err("not_found", "Notebook not found")
  return ok(note)
}

/**
 * Add a page after `after` (a page id; null = at the start; undefined = at the end). Paper and
 * size copy the neighbour unless given. Whiteboards have exactly one page.
 */
export async function addPage(store: Store, noteId: string, opts: { after?: string | null } & PageStyle = {}): Promise<Result<string, NotebookError>> {
  const note = await notebookOf(store, noteId)
  if (!note.ok) return note
  if (note.value.kind === "whiteboard") return err("whiteboard", "A whiteboard has one page")
  const pages = await listPages(store, noteId)
  const after = opts.after === undefined ? (pages.at(-1)?.id ?? null) : opts.after
  const rank = await rankAfter(store, pages, after)
  if (!rank.ok) return rank
  const like = pages.find((p) => p.id === after) ?? pages[0]
  const size = opts.size ?? (like?.width_pt && like.height_pt ? { width_pt: like.width_pt, height_pt: like.height_pt } : A4)
  const id = await store.create("note_pages", {
    note_id: noteId,
    rank: rank.value,
    width_pt: size.width_pt,
    height_pt: size.height_pt,
    paper: opts.paper ?? like?.paper ?? "lined",
    paper_spacing_pt: opts.paper_spacing_pt ?? like?.paper_spacing_pt ?? null,
    paper_colour: opts.paper_colour ?? like?.paper_colour ?? null,
    bookmarked: false,
  })
  return ok(id)
}

/** Move a page to right after `after` (null = first). Concurrent moves of one page: later wins. */
export async function movePage(store: Store, pageId: string, after: string | null): Promise<Result<void, NotebookError>> {
  const page = await store.db.note_pages.get(pageId)
  if (!page) return err("not_found", "Page not found")
  if (after === pageId) return ok(undefined)
  const others = (await listPages(store, page.note_id)).filter((p) => p.id !== pageId)
  const rank = await rankAfter(store, others, after)
  if (!rank.ok) return rank
  await store.update("note_pages", pageId, { rank: rank.value })
  return ok(undefined)
}

/** Move a page to Trash ("Page 4 of Biology"); its ink stays and comes back on restore. */
export async function deletePage(store: Store, pageId: string): Promise<void> {
  await store.remove("note_pages", pageId)
}

export async function restorePage(store: Store, pageId: string): Promise<void> {
  await store.restore("note_pages", pageId)
}

export async function setBookmark(store: Store, pageId: string, bookmarked: boolean): Promise<void> {
  await store.update("note_pages", pageId, { bookmarked })
}

export async function setTabColour(store: Store, pageId: string, colour: string | null): Promise<void> {
  await store.update("note_pages", pageId, { tab_colour: colour })
}

export async function setPaper(store: Store, pageId: string, style: Omit<PageStyle, "size">): Promise<void> {
  const fields: Partial<NotePage> = {}
  if (style.paper !== undefined) fields.paper = style.paper
  if (style.paper_spacing_pt !== undefined) fields.paper_spacing_pt = style.paper_spacing_pt
  if (style.paper_colour !== undefined) fields.paper_colour = style.paper_colour
  await store.update("note_pages", pageId, fields)
}

async function isLockedPage(store: Store, page: Stored<"note_pages">): Promise<boolean> {
  return Boolean((await store.db.notes.get(page.note_id))?.locked)
}

/**
 * Rename a page. While the notebook is locked the title lives in the page doc's encrypted
 * `meta` (pass the open doc, opened with the key) and the record stays blank.
 */
export async function setPageTitle(store: Store, pageId: string, title: string, doc?: Y.Doc): Promise<Result<void, NotebookError>> {
  const page = await store.db.note_pages.get(pageId)
  if (!page) return err("not_found", "Page not found")
  const clean = title.trim().slice(0, 200)
  if (await isLockedPage(store, page)) {
    if (!doc) return err("locked", "Unlock the notebook first")
    doc.transact(() => pageMaps(doc).meta.set("title", clean), PAGE_LOCAL)
    return ok(undefined)
  }
  if ((page.title ?? "") !== clean) await store.update("note_pages", pageId, { title: clean })
  return ok(undefined)
}

/** The page's title, from the record, or from the encrypted meta while locked. */
export function pageTitle(page: Stored<"note_pages">, doc?: Y.Doc): string {
  const fromMeta = doc ? pageMaps(doc).meta.get("title") : undefined
  return typeof fromMeta === "string" && fromMeta ? fromMeta : (page.title ?? "")
}

/** Open a page's Yjs doc (all pages of a locked notebook use the notebook's key). */
export function openPageDoc(store: Store, pageId: string, key?: CryptoKey, onError?: (e: unknown) => void): OpenDoc {
  return openDoc(store, pageId, key, onError)
}

/**
 * Save a page thumbnail in the device-only cache. Never written for a locked notebook (returns
 * false); locking deletes the notebook's rows.
 */
export async function writePageCache(store: Store, row: PageCacheRow): Promise<boolean> {
  const { db } = store
  // One transaction, so a lock written meanwhile can never be followed by a thumbnail.
  return db.transaction("rw", [db.notes, db.note_pages, db.page_cache], async () => {
    const page = await db.note_pages.get(row.page_id)
    if (!page || (await isLockedPage(store, page))) return false
    await db.page_cache.put(row)
    return true
  })
}
