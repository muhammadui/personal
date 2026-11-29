import { Button, Chip, EmptyState, IconButton, List, SectionLabel } from "@personal/ui"
import { Link, useNavigate, useSearch } from "@tanstack/react-router"
import { ChevronLeft, FileText, Folder, FolderPlus, Hash, MoreHorizontal, NotebookPen, Plus, Search, Trash2 } from "lucide-react"
import { useEffect, useState } from "react"
import { addNote, filterNotes, folderPath, noteFolderLabel, notesInFolder, notesList, notesWithTag, openTasksWithTag, type Stored } from "@personal/client"
import { useStore } from "../data/session"
import { useLiveQuery } from "../data/use-live-query"
import { FolderActions } from "../ui/folders/folder-actions"
import { FolderIcon } from "../ui/folders/folder-icon"
import { FolderSheet } from "../ui/folders/folder-sheet"
import { HeaderStatus } from "../ui/header-status"
import { useFolders } from "../ui/hooks/use-folders"
import { useNow } from "../ui/hooks/use-now"
import { useNoteTags, useTags } from "../ui/hooks/use-tags"
import { useTimeZone } from "../ui/hooks/use-time-zone"
import { NewNotebookSheet } from "../ui/notebook/new-notebook-sheet"
import { NoteGridCard } from "../ui/notes/note-grid-card"
import { NoteListRow } from "../ui/notes/note-list-row"
import { PageHeader } from "../ui/page-header"
import { TagActions } from "../ui/tags/tag-actions"
import { TaskList } from "../ui/tasks/task-list"

const ICON14 = { size: 14, strokeWidth: 2, "aria-hidden": true } as const

/**
 * PhoneNotes / Notes: search, filter chips (pinned, folders, tags), pinned cards, then recent notes
 * (list on phones, grid on desktop). `?folder=` shows one folder with its subfolders; `?tag=`
 * shows the notes and open tasks with that tag.
 */
export function NotesPage() {
  const store = useStore()
  const timeZone = useTimeZone()
  const now = useNow()
  const navigate = useNavigate()
  const search = useSearch({ from: "/notes" })
  const [query, setQuery] = useState("")
  const [pinnedOnly, setPinnedOnly] = useState(false)
  const [newFolder, setNewFolder] = useState(false)
  const [newNotebook, setNewNotebook] = useState(false)
  const [menu, setMenu] = useState(false)
  const { tree, folders, loaded: foldersLoaded } = useFolders()
  const { tags, loaded: tagsLoaded } = useTags()
  const noteTags = useNoteTags()
  const folderId = search.folder
  const tagId = search.tag
  const notes = useLiveQuery(
    () => (folderId ? notesInFolder(store.db, folderId) : tagId ? notesWithTag(store.db, tagId) : notesList(store.db)),
    [store, folderId, tagId],
    null,
  )
  useEffect(() => {
    setPinnedOnly(false)
    setQuery("")
  }, [folderId, tagId])
  const tagTasks = useLiveQuery(async () => (tagId ? openTasksWithTag(store.db, tagId) : []), [store, tagId], [] as Stored<"tasks">[])

  const folder = folderId ? folders.find((f) => f.id === folderId) : undefined
  const tag = tagId ? tags.find((t) => t.id === tagId) : undefined
  const path = folder ? folderPath(folders, folder.id) : []
  const parent = path.length > 1 ? path[path.length - 2] : undefined

  const create = async () => {
    const id = await addNote(store, folder?.id ?? null)
    void navigate({ to: "/notes/$noteId", params: { noteId: id } })
  }
  const openFolder = (id: string) => void navigate({ to: "/notes", search: { folder: id } })
  const openTag = (id: string) => void navigate({ to: "/notes", search: { tag: id } })
  const backToParent = () => void navigate(parent ? { to: "/notes", search: { folder: parent.id } } : { to: "/notes" })

  if ((folderId && foldersLoaded && !folder) || (tagId && tagsLoaded && !tag)) {
    return (
      <>
        <div className="-mx-3 -mb-2 md:hidden">
          <Link to="/notes" className="btn btn-ghost" style={{ padding: "0 8px", gap: 2, color: "var(--text-accent)" }}>
            <ChevronLeft size={20} strokeWidth={2} aria-hidden />
            Notes
          </Link>
        </div>
        <EmptyState icon={<FileText size={24} strokeWidth={2} aria-hidden />} title={folderId ? "This folder was deleted" : "This tag was deleted"}>
          {folderId ? "Restore it from Trash if you need it back." : "Its notes and tasks are still in your notes and lists."}
        </EmptyState>
      </>
    )
  }

  const folderLabel = (n: Stored<"notes">) => noteFolderLabel(n, folders, folder)

  const q = query.trim().toLowerCase()
  const filtered = filterNotes(notes ?? [], { query, pinnedOnly, noteTags })
  const pinned = filtered.filter((n) => n.pinned)
  const rest = filtered.filter((n) => !n.pinned)
  const subfolders = tree.filter((n) => (folder ? n.parentAlive && n.folder.parent_id === folder.id : n.depth === 0))
  const usedTags = tags.filter((t) => t.notes > 0)
  const empty = notes !== null && notes.length === 0 && (!tagId || tagTasks.length === 0)

  const title = folder ? folder.name : tag ? `#${tag.name}` : null

  return (
    <>
      {folder || tag ? (
        <div className="-mx-3 -mb-2 md:hidden">
          <button type="button" className="btn btn-ghost" style={{ padding: "0 8px", gap: 2, color: "var(--text-accent)" }} onClick={backToParent}>
            <ChevronLeft size={20} strokeWidth={2} aria-hidden />
            {parent?.name ?? "Notes"}
          </button>
        </div>
      ) : null}
      <PageHeader
        eyebrow={
          folder ? (
            <span className="flex flex-wrap items-center gap-1">
              <Link to="/notes" style={{ color: "inherit" }}>
                All notes
              </Link>
              {path.slice(0, -1).map((f) => (
                <span key={f.id} className="contents">
                  <span aria-hidden>/</span>
                  <Link to="/notes" search={{ folder: f.id }} style={{ color: "inherit" }}>
                    {f.name}
                  </Link>
                </span>
              ))}
            </span>
          ) : tag ? (
            <Link to="/notes" style={{ color: "inherit" }}>
              All notes
            </Link>
          ) : undefined
        }
        title={
          title ?? (
            <>
              <span className="md:hidden">Notes</span>
              <span className="hidden md:inline">All notes</span>
            </>
          )
        }
        actions={
          <>
            {!folder && !tag ? (
              <IconButton large label="Trash" className="md:hidden" onClick={() => void navigate({ to: "/trash" })}>
                <Trash2 size={20} strokeWidth={2} aria-hidden />
              </IconButton>
            ) : null}
            {!tag ? (
              <IconButton large label={folder ? "New folder inside" : "New folder"} onClick={() => setNewFolder(true)}>
                <FolderPlus size={20} strokeWidth={2} aria-hidden />
              </IconButton>
            ) : null}
            {folder || tag ? (
              <IconButton large label={folder ? "Folder actions" : "Tag actions"} onClick={() => setMenu(true)}>
                <MoreHorizontal size={20} strokeWidth={2} aria-hidden />
              </IconButton>
            ) : null}
            {!tag ? (
              <>
                <IconButton large label="New notebook" className="md:hidden" onClick={() => setNewNotebook(true)}>
                  <NotebookPen size={20} strokeWidth={2} aria-hidden />
                </IconButton>
                <IconButton large label="New note" className="md:hidden" onClick={() => void create()}>
                  <Plus size={20} strokeWidth={2} aria-hidden />
                </IconButton>
                <Button className="hidden md:inline-flex" onClick={() => setNewNotebook(true)}>
                  <NotebookPen size={16} strokeWidth={2} aria-hidden />
                  New notebook
                </Button>
                <Button variant="primary" className="hidden md:inline-flex" onClick={() => void create()}>
                  <Plus size={16} strokeWidth={2} aria-hidden />
                  New note
                </Button>
              </>
            ) : null}
            <span className="hidden md:contents">
              <HeaderStatus />
            </span>
          </>
        }
      />
      {empty && !folder && !tag ? (
        <EmptyState
          icon={<FileText size={24} strokeWidth={2} aria-hidden />}
          title="No notes yet"
          action={
            <Button variant="primary" size="sm" onClick={() => void create()}>
              <Plus size={14} strokeWidth={2} aria-hidden />
              New note
            </Button>
          }
        >
          Write anything: lists, ideas, meeting notes. It saves as you type.
        </EmptyState>
      ) : notes ? (
        <>
          {notes.length > 0 ? (
            <label className="searchbox enter enter-1" style={{ height: 44 }}>
              <Search size={18} strokeWidth={2} aria-hidden />
              <span className="sr-only">Search notes</span>
              <input type="search" placeholder={`Search ${notes.length} ${notes.length === 1 ? "note" : "notes"}`} value={query} onChange={(e) => setQuery(e.target.value)} />
            </label>
          ) : null}
          {!tag ? (
            <div className="enter enter-2 flex gap-2 overflow-x-auto">
              <Chip on={!pinnedOnly} className="shrink-0 whitespace-nowrap" onClick={() => setPinnedOnly(false)}>
                All · {notes.length}
              </Chip>
              <Chip on={pinnedOnly} className="shrink-0 whitespace-nowrap" onClick={() => setPinnedOnly(true)}>
                Pinned · {notes.filter((n) => n.pinned).length}
              </Chip>
              {subfolders.map((n) => (
                <Chip key={n.folder.id} className="shrink-0 whitespace-nowrap" onClick={() => openFolder(n.folder.id)}>
                  <Folder {...ICON14} />
                  {n.folder.name}
                  {n.count ? ` · ${n.count}` : ""}
                </Chip>
              ))}
              {!folder
                ? usedTags.map((t) => (
                    <Chip key={t.id} className="shrink-0 whitespace-nowrap" onClick={() => openTag(t.id)}>
                      <Hash {...ICON14} />
                      {t.name}
                    </Chip>
                  ))
                : null}
            </div>
          ) : null}
          {empty && folder ? (
            <EmptyState
              icon={<FolderIcon colour={folder.colour} size={20} />}
              title={`Nothing in ${folder.name} yet`}
              action={
                <Button size="sm" onClick={() => void create()}>
                  <Plus size={14} strokeWidth={2} aria-hidden />
                  New note
                </Button>
              }
            >
              Add a note here, or move one in from its More menu.
            </EmptyState>
          ) : null}
          {empty && tag ? (
            <EmptyState icon={<Hash size={24} strokeWidth={2} aria-hidden />} title={`Nothing tagged #${tag.name}`}>
              Add this tag to a note or task from its Tags button.
            </EmptyState>
          ) : null}
          {notes.length > 0 && filtered.length === 0 ? (
            <EmptyState icon={<Search size={24} strokeWidth={2} aria-hidden />} title={q ? `No results for “${query.trim()}”` : "No pinned notes here"}>
              {q ? "Check the spelling, or try fewer words." : "Pin a note from its top bar to see it here."}
            </EmptyState>
          ) : null}
          {pinned.length > 0 ? (
            <section className="flex flex-col gap-2 md:gap-3">
              <SectionLabel className="enter enter-3">Pinned</SectionLabel>
              <div className="grid grid-cols-2 gap-3 md:grid-cols-[repeat(auto-fill,minmax(240px,1fr))] md:gap-4">
                {pinned.map((n, i) => (
                  <NoteGridCard key={n.id} note={n} now={now} timeZone={timeZone} folder={folderLabel(n)} tags={noteTags.get(n.id)} className={i < 6 ? `enter enter-${i + 3}` : ""} />
                ))}
              </div>
            </section>
          ) : null}
          {rest.length > 0 ? (
            <section className="flex flex-col gap-2 md:gap-3">
              <SectionLabel className="enter enter-5">{tag ? "Notes" : "Recent"}</SectionLabel>
              <div className="md:hidden">
                <List>
                  {rest.map((n, i) => (
                    <NoteListRow key={n.id} note={n} now={now} timeZone={timeZone} folder={folderLabel(n)} tags={noteTags.get(n.id)} className={i < 4 ? `enter enter-${i + 5}` : ""} />
                  ))}
                </List>
              </div>
              <div className="hidden gap-4 md:grid md:grid-cols-[repeat(auto-fill,minmax(240px,1fr))]">
                {rest.map((n, i) => (
                  <NoteGridCard key={n.id} note={n} now={now} timeZone={timeZone} folder={folderLabel(n)} tags={noteTags.get(n.id)} className={i < 4 ? `enter enter-${i + 5}` : ""} />
                ))}
              </div>
            </section>
          ) : null}
          {tag && tagTasks.length > 0 ? (
            <section className="flex flex-col gap-2 md:gap-3">
              <SectionLabel className="enter enter-6">Tasks</SectionLabel>
              <TaskList tasks={tagTasks} now={now} timeZone={timeZone} showList />
            </section>
          ) : null}
        </>
      ) : null}

      <NewNotebookSheet open={newNotebook} onClose={() => setNewNotebook(false)} folderId={folder?.id ?? null} onCreated={(id) => void navigate({ to: "/notes/$noteId", params: { noteId: id } })} />
      {newFolder ? <FolderSheet open onClose={() => setNewFolder(false)} parent={folder} onCreated={openFolder} /> : null}
      {folder ? <FolderActions open={menu} onClose={() => setMenu(false)} folder={folder} onCreated={openFolder} onDeleted={backToParent} /> : null}
      {tag ? <TagActions key={tag.id} open={menu} onClose={() => setMenu(false)} tag={tag} onDeleted={() => void navigate({ to: "/notes" })} /> : null}
    </>
  )
}

