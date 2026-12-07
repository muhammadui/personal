import {
  addPage,
  applyTemplate,
  deletePage,
  folderPath,
  listPages,
  lockNotebook,
  moveNoteToFolder,
  movePage,
  removeNotebookLock,
  restorePage,
  setBookmark,
  templateSize,
  unlockedKey,
  unlockNotebook,
  type Stored,
  type WhiteboardTemplateId,
} from "@personal/client"
import { Button, Chip, Dialog, IconButton, SyncStatus } from "@personal/ui"
import { useNavigate, useSearch } from "@tanstack/react-router"
import { Bookmark, BookmarkCheck, ChevronLeft, Lock, MoreHorizontal, Redo2, Settings2, Undo2 } from "lucide-react"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { UNITS_PER_PT } from "@personal/core"
import { useStore } from "../../data/session"
import { useLiveQuery } from "../../data/use-live-query"
import { FolderPickerSheet } from "../folders/folder-picker-sheet"
import { useFolders } from "../hooks/use-folders"
import { LockSheet } from "../notes/lock-sheet"
import { LockedNote } from "../notes/locked-note"
import { useToast } from "../shell/toast-provider"
import { useSyncLabel } from "../shell/use-sync-label"
import { NotebookActionsSheet } from "./notebook-actions-sheet"
import { NotebookPresentation } from "./notebook-presentation"
import { PageCanvas, type CanvasApi } from "./page-canvas"
import { PageSheet } from "./page-sheet"
import { PageStrip } from "./page-strip"
import { usePageThumbs } from "./page-thumbs"
import { usePenState } from "./pen-settings"
import { PenToolbar, TOOL_HINTS } from "./pen-toolbar"
import { StickerSheet } from "./sticker-sheet"
import { usePageDocs } from "./use-page-docs"

/** Let React unmount the canvas (and close its page docs) before the stored updates are rewritten. */
const nextTick = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

/**
 * A notebook or whiteboard (R1-2..R1-4; docs/design/screens/Notebook.md): the pen toolbar, the
 * current page to draw on, and the page strip. Every change goes through @personal/client (records
 * through the Store, ink through the page's Yjs doc); nothing here talks to the network.
 */
export function NotebookView({ note }: { note: Stored<"notes"> }) {
  const store = useStore()
  const navigate = useNavigate()
  const search = useSearch({ from: "/notes/$noteId" })
  const sync = useSyncLabel()
  const { showToast } = useToast()
  const { folders } = useFolders()
  const [pen, setPen] = usePenState()
  const whiteboard = note.kind === "whiteboard"
  const noun = whiteboard ? "whiteboard" : "notebook"

  const [key, setKey] = useState<CryptoKey | undefined>(() => unlockedKey(note.id))
  const [changingLock, setChangingLock] = useState(false)
  const [menu, setMenu] = useState(false)
  const [pageMenu, setPageMenu] = useState(false)
  const [locking, setLocking] = useState(false)
  const [unlockConfirm, setUnlockConfirm] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [moving, setMoving] = useState(false)
  const [presenting, setPresenting] = useState(false)
  const [bookmarkedOnly, setBookmarkedOnly] = useState(false)
  const [title, setTitle] = useState(note.title)
  const [undoState, setUndoState] = useState({ undo: false, redo: false })
  const [stickers, setStickers] = useState(false)
  const canvasApi = useRef<CanvasApi | null>(null)

  useEffect(() => setTitle(note.title), [note.title])
  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === "hidden") setKey(undefined)
    }
    document.addEventListener("visibilitychange", onVisibility)
    return () => document.removeEventListener("visibilitychange", onVisibility)
  }, [])

  const pages = useLiveQuery(() => listPages(store, note.id), [store, note.id], null as Stored<"note_pages">[] | null)
  const list = useMemo(() => pages ?? [], [pages])
  const wanted = search.page && list.some((p) => p.id === search.page) ? search.page : (list[0]?.id ?? null)
  const currentId = wanted
  const index = list.findIndex((p) => p.id === currentId)
  const page = index >= 0 ? list[index]! : null

  const select = useCallback((id: string) => void navigate({ to: "/notes/$noteId", params: { noteId: note.id }, search: { page: id }, replace: true }), [navigate, note.id])

  const lockedOut = Boolean(note.locked) && !key
  const docs = usePageDocs(
    store,
    list.map((p) => p.id),
    lockedOut || changingLock ? null : currentId,
    note.locked ? key : undefined,
  )
  const thumbs = usePageThumbs(store, note, list)

  // Undo / redo availability for the current page.
  useEffect(() => {
    const um = docs.undo
    if (!um) {
      setUndoState({ undo: false, redo: false })
      return
    }
    const update = () => setUndoState({ undo: um.undoStack.length > 0, redo: um.redoStack.length > 0 })
    update()
    um.on("stack-item-added", update)
    um.on("stack-item-popped", update)
    um.on("stack-cleared", update)
    return () => {
      um.off("stack-item-added", update)
      um.off("stack-item-popped", update)
      um.off("stack-cleared", update)
    }
  }, [docs.undo])

  // Thumbnails follow local ink a moment after drawing stops.
  useEffect(() => {
    const doc = docs.doc
    if (!doc) return
    const onUpdate = () => thumbs.changed()
    doc.on("update", onUpdate)
    return () => doc.off("update", onUpdate)
  }, [docs.doc, thumbs])

  const undo = useCallback(() => docs.undo?.undo(), [docs.undo])
  const redo = useCallback(() => docs.undo?.redo(), [docs.undo])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)) return
      if (!(e.metaKey || e.ctrlKey) || e.altKey) return
      const k = e.key.toLowerCase()
      if (k === "z" && !e.shiftKey) {
        e.preventDefault()
        undo()
      } else if ((k === "z" && e.shiftKey) || k === "y") {
        e.preventDefault()
        redo()
      }
    }
    document.addEventListener("keydown", onKey)
    return () => document.removeEventListener("keydown", onKey)
  }, [undo, redo])

  if (lockedOut && !changingLock) return <LockedNote note={note} onUnlock={setKey} unlock={(n, pin) => unlockNotebook(store, n, pin)} noun={noun} />

  const path = folderPath(folders, note.folder_id)
  const pathText = path.map((f) => f.name).join(" / ")
  const inFolder = path.length > 0 ? path[path.length - 1]!.id : null
  const back = () => void navigate(inFolder ? { to: "/notes", search: { folder: inFolder } } : { to: "/notes" })
  const saved = sync.state === "off" ? <SyncStatus pill state="off" label={sync.pending ? `Offline · ${sync.pending} saved on this device` : "Saved on this device"} /> : <SyncStatus state="ok" label="Saved" />

  const saveTitle = () => {
    const clean = title.trim().slice(0, 200)
    if (clean !== note.title) void store.update("notes", note.id, { title: clean })
  }

  const add = async () => {
    const r = await addPage(store, note.id, { after: currentId })
    if (r.ok) select(r.value)
    else showToast({ message: r.message })
  }
  const move = async (id: string, after: string | null) => {
    const r = await movePage(store, id, after)
    if (!r.ok) showToast({ message: r.message })
  }
  const removePage = async () => {
    if (!page || list.length <= 1) return
    setPageMenu(false)
    const next = list[index + 1] ?? list[index - 1]
    await deletePage(store, page.id)
    if (next) select(next.id)
    const id = page.id
    showToast({ message: `Page ${index + 1} moved to Trash`, actionLabel: "Undo", onAction: () => void restorePage(store, id).then(() => select(id)) })
  }

  const lock = async (pin: string) => {
    await docs.flush()
    setChangingLock(true)
    await nextTick()
    try {
      const fresh = await store.db.notes.get(note.id)
      if (!fresh) throw new Error("Notebook not found")
      const k = await lockNotebook(store, fresh, pin)
      setKey(k)
      setLocking(false)
      showToast({ message: whiteboard ? "Whiteboard locked" : "Notebook locked" })
    } finally {
      setChangingLock(false)
    }
  }
  const unlockForGood = async () => {
    if (!key) return
    setUnlockConfirm(false)
    await docs.flush()
    setChangingLock(true)
    await nextTick()
    try {
      const fresh = await store.db.notes.get(note.id)
      if (!fresh) throw new Error("Notebook not found")
      await removeNotebookLock(store, fresh, key)
      setKey(undefined)
      showToast({ message: "Lock removed" })
    } catch (e) {
      console.error("Could not remove lock", e)
      showToast({ message: "Couldn't remove the lock. Try again." })
    } finally {
      setChangingLock(false)
    }
  }

  const exportPdf = async () => {
    setMenu(false)
    showToast({ message: "Preparing the PDF…" })
    try {
      await docs.flush()
      // pdf-lib is loaded only when a PDF is made.
      const { downloadBytes, notebookPdf, pdfFileName } = await import("./notebook-pdf")
      const bytes = await notebookPdf(store, note, note.locked ? key : undefined)
      downloadBytes(pdfFileName(note.title), bytes, "application/pdf")
      showToast({ message: "PDF saved to your downloads" })
    } catch (e) {
      console.error("PDF export failed", e)
      showToast({ message: "Couldn't make the PDF. Try again." })
    }
  }

  const remove = async () => {
    setConfirmDelete(false)
    await store.remove("notes", note.id)
    showToast({ message: "Moved to Trash", actionLabel: "Undo", onAction: () => void store.restore("notes", note.id) })
    back()
  }

  const addTemplate = (id: WhiteboardTemplateId) => {
    const doc = docs.doc
    const centre = canvasApi.current?.centre()
    if (!doc || !centre) return
    const size = templateSize(id)
    applyTemplate(doc, id, { x: Math.round(centre.x - (size.w * UNITS_PER_PT) / 2), y: Math.round(centre.y - (size.h * UNITS_PER_PT) / 2) })
  }

  const pageLabel = whiteboard ? "Whiteboard" : `Page ${index + 1} of ${list.length}`

  return (
    <div className="flex flex-col gap-3">
      <header className="-mx-3 flex flex-wrap items-center gap-1 md:mx-0 md:gap-2">
        <button type="button" className="btn btn-ghost" style={{ padding: "0 8px", gap: 2, color: "var(--text-accent)" }} onClick={back}>
          <ChevronLeft size={20} strokeWidth={2} aria-hidden />
          Notes
        </button>
        <span className="t-meta hidden md:inline" aria-live="polite">
          {page ? pageLabel : null}
        </span>
        <span className="flex-1" />
        <IconButton plain large label="Undo" disabled={!undoState.undo} onClick={undo}>
          <Undo2 size={20} strokeWidth={2} aria-hidden />
        </IconButton>
        <IconButton plain large label="Redo" disabled={!undoState.redo} onClick={redo}>
          <Redo2 size={20} strokeWidth={2} aria-hidden />
        </IconButton>
        <span className="mx-1 hidden sm:inline">{saved}</span>
        {note.locked ? (
          <span className="flex px-1" style={{ color: "var(--ink-muted)" }} title={`Locked ${noun}`} aria-label={`Locked ${noun}`} role="img">
            <Lock size={18} strokeWidth={2} aria-hidden />
          </span>
        ) : null}
        {page && !whiteboard ? (
          <IconButton plain large label={page.bookmarked ? "Remove bookmark" : "Bookmark page"} aria-pressed={page.bookmarked} onClick={() => void setBookmark(store, page.id, !page.bookmarked)} style={page.bookmarked ? { color: "var(--text-accent)" } : undefined}>
            {page.bookmarked ? <BookmarkCheck size={20} strokeWidth={2} aria-hidden /> : <Bookmark size={20} strokeWidth={2} aria-hidden />}
          </IconButton>
        ) : null}
        <IconButton plain large label={whiteboard ? "Board options" : "Page options"} onClick={() => setPageMenu(true)} disabled={!page}>
          <Settings2 size={20} strokeWidth={2} aria-hidden />
        </IconButton>
        <IconButton plain large label="More" onClick={() => setMenu(true)}>
          <MoreHorizontal size={20} strokeWidth={2} aria-hidden />
        </IconButton>
      </header>
      <input
        aria-label={whiteboard ? "Whiteboard name" : "Notebook name"}
        className="t-title2 w-full border-0 bg-transparent p-0 outline-none"
        placeholder={whiteboard ? "Untitled whiteboard" : "Untitled notebook"}
        value={title}
        maxLength={200}
        onChange={(e) => setTitle(e.target.value)}
        onBlur={saveTitle}
        onKeyDown={(e) => {
          if (e.key === "Enter") (e.target as HTMLInputElement).blur()
        }}
      />

      <div className="flex flex-col gap-3 md:flex-row md:items-start md:gap-5">
        <div className="md:sticky md:top-4 md:z-10">
          <PenToolbar pen={pen} onChange={setPen} className="nb-tools-vertical" whiteboard={whiteboard} onStickers={() => setStickers(true)} />
        </div>
        <div className="min-w-0 flex-1">
          <div className="nb-sheet-page mx-auto" style={{ maxWidth: whiteboard ? undefined : 820 }}>
            {changingLock ? (
              <p className="p-6 text-base text-faint">{note.locked ? "Removing the lock…" : "Locking…"}</p>
            ) : docs.failed ? (
              <p className="p-6 text-base text-faint">This page can't be opened on this device.</p>
            ) : page && docs.doc ? (
              <PageCanvas key={page.id} doc={docs.doc} page={page} pen={pen} onPenChange={setPen} label={pageLabel} endless={whiteboard} apiRef={canvasApi} onError={(message) => showToast({ message })} />
            ) : (
              <div style={{ aspectRatio: "595 / 842" }} aria-busy="true" />
            )}
          </div>
          <p className="t-meta mt-2 text-center" style={{ fontSize: 12 }} aria-live="polite" data-testid="tool-hint">
            {TOOL_HINTS[pen.tool]}
          </p>
        </div>
        {!whiteboard ? (
          <aside aria-label="Page strip" className="flex flex-col gap-2 md:w-[104px] md:shrink-0">
            <Chip on={bookmarkedOnly} className="self-start whitespace-nowrap" onClick={() => setBookmarkedOnly((v) => !v)} aria-pressed={bookmarkedOnly}>
              <Bookmark size={14} strokeWidth={2} aria-hidden />
              Bookmarks
            </Chip>
            <PageStrip
              pages={list}
              currentId={currentId}
              thumbs={thumbs.urls}
              bookmarkedOnly={bookmarkedOnly}
              onSelect={select}
              onAdd={() => void add()}
              onMove={(id, after) => void move(id, after)}
              vertical
              locked={Boolean(note.locked)}
            />
          </aside>
        ) : null}
      </div>

      {page ? (
        <PageSheet
          open={pageMenu}
          onClose={() => setPageMenu(false)}
          page={page}
          number={index + 1}
          count={list.length}
          whiteboard={whiteboard}
          onMoveEarlier={() => void move(page.id, list[index - 2]?.id ?? null)}
          onMoveLater={() => list[index + 1] && void move(page.id, list[index + 1]!.id)}
          onDelete={() => void removePage()}
          {...(whiteboard ? { onTemplate: addTemplate } : {})}
        />
      ) : null}
      <NotebookActionsSheet
        open={menu}
        onClose={() => setMenu(false)}
        note={note}
        folderLabel={pathText}
        pageCount={list.length}
        onCover={(id) => void store.update("notes", note.id, { cover: id })}
        onPdf={() => void exportPdf()}
        onPresent={() => {
          setMenu(false)
          void docs.flush().then(() => setPresenting(true))
        }}
        onMove={() => {
          setMenu(false)
          setMoving(true)
        }}
        onToggleFavourite={() => {
          void store.update("notes", note.id, { favourite: !note.favourite })
          setMenu(false)
        }}
        onLock={() => {
          setMenu(false)
          setLocking(true)
        }}
        onRemoveLock={() => {
          setMenu(false)
          setUnlockConfirm(true)
        }}
        onDelete={() => {
          setMenu(false)
          setConfirmDelete(true)
        }}
      />
      <StickerSheet open={stickers} onClose={() => setStickers(false)} value={pen.sticker} onPick={(id) => setPen({ sticker: id, tool: "sticker" })} />
      <NotebookPresentation open={presenting} onClose={() => setPresenting(false)} store={store} pages={list} startAt={Math.max(0, index)} cryptoKey={note.locked ? key : undefined} />
      <FolderPickerSheet
        open={moving}
        onClose={() => setMoving(false)}
        title="Move to folder"
        value={inFolder}
        noneLabel="Not in a folder"
        onPick={(id) => {
          void moveNoteToFolder(store, note.id, id)
          showToast({ message: id ? `Moved to ${folders.find((f) => f.id === id)?.name ?? "folder"}` : "Removed from its folder" })
        }}
      />
      <LockSheet open={locking} onClose={() => setLocking(false)} onLock={lock} noun={noun} />
      <Dialog
        open={unlockConfirm}
        onClose={() => setUnlockConfirm(false)}
        title="Remove the lock?"
        actions={
          <>
            <Button variant="ghost" onClick={() => setUnlockConfirm(false)}>
              Cancel
            </Button>
            <Button variant="danger" onClick={() => void unlockForGood()}>
              Remove lock
            </Button>
          </>
        }
      >
        The {noun} will open without a PIN on every device you're signed in on.
      </Dialog>
      <Dialog
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        title={`Delete this ${noun}?`}
        actions={
          <>
            <Button variant="ghost" onClick={() => setConfirmDelete(false)}>
              Cancel
            </Button>
            <Button variant="danger" onClick={() => void remove()}>
              Delete {noun}
            </Button>
          </>
        }
      >
        It moves to Trash with all its pages. You can restore it for 30 days.
      </Dialog>
    </div>
  )
}
