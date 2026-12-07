import { Button, Card, Dialog, EmptyState, IconButton, SectionLabel, SyncStatus } from "@personal/ui"
import { useNavigate, useParams } from "@tanstack/react-router"
import { Bell, ChevronLeft, FileText, Hash, Lock, MoreHorizontal, Pin, PinOff } from "lucide-react"
import { useCallback, useEffect, useState } from "react"
import { activeReminderFor, cancelReminder, folderPath, isNotebook, isOpenableNote, lockNote, moveNoteToFolder, removeLock, saveAsTemplate, setReminder, tagsForNote, unlockedKey, WEB_NOTE_KINDS, type Stored } from "@personal/client"
import { useStore } from "../data/session"
import { useLiveQuery } from "../data/use-live-query"
import { FolderPickerSheet } from "../ui/folders/folder-picker-sheet"
import { dueLabel, editedLabel, editedOnLabel } from "@personal/client"
import { useFolders } from "../ui/hooks/use-folders"
import { useNow } from "../ui/hooks/use-now"
import { useTimeZone } from "../ui/hooks/use-time-zone"
import { NotebookView } from "../ui/notebook/notebook-view"
import { LockSheet } from "../ui/notes/lock-sheet"
import { LockedNote } from "../ui/notes/locked-note"
import type { NoteApi } from "../ui/notes/note-body"
import { NoteActionsSheet } from "../ui/notes/note-actions-sheet"
import { NoteEditor } from "../ui/notes/note-editor"
import type { PmNode } from "../ui/notes/note-markdown"
import { useNotePrint } from "../ui/notes/note-print"
import { PresentationMode } from "../ui/notes/presentation-mode"
import { TemplateNameSheet } from "../ui/notes/template-name-sheet"
import { VersionHistory } from "../ui/notes/version-history"
import { DueSheet } from "../ui/reminders/due-sheet"
import { emitUi } from "../ui/shell/events"
import { useToast } from "../ui/shell/toast-provider"
import { useSyncLabel } from "../ui/shell/use-sync-label"
import { TagChips } from "../ui/tags/tag-chips"
import { TagPickerSheet } from "../ui/tags/tag-picker-sheet"

/** Let React unmount the editor (and its Y.Doc handle) before the stored updates are rewritten. */
const nextTick = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

/** PhoneEditor / Editor, with PhoneLocked in front of locked notes. */
export function NotePage() {
  const { noteId } = useParams({ from: "/notes/$noteId" })
  const store = useStore()
  const timeZone = useTimeZone()
  const now = useNow()
  const navigate = useNavigate()
  const sync = useSyncLabel()
  const { showToast } = useToast()
  const [menu, setMenu] = useState(false)
  const [reminding, setReminding] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [locking, setLocking] = useState(false)
  const [unlockConfirm, setUnlockConfirm] = useState(false)
  const [history, setHistory] = useState(false)
  const [presenting, setPresenting] = useState(false)
  /** The note as it was when presenting started; kept while the presentation fades out. */
  const [presentDoc, setPresentDoc] = useState<PmNode | null>(null)
  const [moving, setMoving] = useState(false)
  const [tagging, setTagging] = useState(false)
  const [savingTemplate, setSavingTemplate] = useState(false)
  const { folders } = useFolders()
  const [api, setApi] = useState<NoteApi | null>(null)
  /** The note key while a locked note is open. Forgotten when the app is hidden. */
  const [key, setKey] = useState<CryptoKey | undefined>(() => unlockedKey(noteId))
  /** True while the lock is being added or removed; the editor is unmounted meanwhile. */
  const [changingLock, setChangingLock] = useState(false)
  const printer = useNotePrint(useCallback((message: string) => showToast({ message }), [showToast]))
  const note = useLiveQuery<Stored<"notes"> | null | undefined>(async () => (await store.db.notes.get(noteId)) ?? null, [store, noteId], undefined)
  const reminder = useLiveQuery(() => activeReminderFor(store.db, noteId), [store, noteId], undefined)
  const tags = useLiveQuery(() => tagsForNote(store.db, noteId), [store, noteId], [] as Stored<"tags">[])

  useEffect(() => {
    if (note && !note.deleted_at && isOpenableNote(note, WEB_NOTE_KINDS)) void store.update("notes", note.id, { last_opened_at: new Date().toISOString() })
    // Only when a note is opened, not on every change to it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [store, note?.id])

  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === "hidden") setKey(undefined)
    }
    document.addEventListener("visibilitychange", onVisibility)
    return () => document.removeEventListener("visibilitychange", onVisibility)
  }, [])

  if (note === undefined) return null
  if (note === null || note.deleted_at) {
    return (
      <EmptyState icon={<FileText size={24} strokeWidth={2} aria-hidden />} title="This note was deleted">
        Restore it from Trash if you need it back.
      </EmptyState>
    )
  }

  // A kind of note from a newer version of the app: read-only here.
  if (!isOpenableNote(note, WEB_NOTE_KINDS)) {
    return (
      <div className="flex flex-col gap-3">
        <header className="-mx-3 flex items-center gap-1 md:mx-0 md:gap-2.5">
          <button type="button" className="btn btn-ghost" style={{ padding: "0 8px", gap: 2, color: "var(--text-accent)" }} onClick={() => void navigate({ to: "/notes" })}>
            <ChevronLeft size={20} strokeWidth={2} aria-hidden />
            Notes
          </button>
        </header>
        <EmptyState icon={<FileText size={24} strokeWidth={2} aria-hidden />} title={note.title || "Untitled"}>
          Update the app to open this note.
        </EmptyState>
      </div>
    )
  }

  // Notebooks and whiteboards (R1-2..R1-4) have their own screen, lock included.
  if (isNotebook(note)) return <NotebookView key={note.id} note={note} />

  if (note.locked && !key && !changingLock) return <LockedNote note={note} onUnlock={setKey} />

  const lock = async (pin: string) => {
    await api?.flush()
    setChangingLock(true)
    await nextTick()
    try {
      const fresh = await store.db.notes.get(note.id)
      if (!fresh) throw new Error("Note not found")
      const k = await lockNote(store, fresh, pin)
      // Older versions are plaintext snapshots; a locked note keeps none.
      setKey(k)
      setLocking(false)
      showToast({ message: "Note locked" })
    } finally {
      setChangingLock(false)
    }
  }

  const unlockForGood = async () => {
    if (!key) return
    setUnlockConfirm(false)
    await api?.flush()
    setChangingLock(true)
    await nextTick()
    try {
      const fresh = await store.db.notes.get(note.id)
      if (!fresh) throw new Error("Note not found")
      await removeLock(store, fresh, key)
      setKey(undefined)
      showToast({ message: "Lock removed" })
    } catch (e) {
      console.error("Could not remove lock", e)
      showToast({ message: "Couldn't remove the lock. Try again." })
    } finally {
      setChangingLock(false)
    }
  }

  const remove = async () => {
    setConfirming(false)
    if (reminder) await cancelReminder(store, reminder.id)
    await store.remove("notes", note.id)
    showToast({ message: "Moved to Trash", actionLabel: "Undo", onAction: () => void store.restore("notes", note.id) })
    void navigate({ to: "/notes" })
  }

  const path = folderPath(folders, note.folder_id)
  const pathText = path.map((f) => f.name).join(" / ")
  const inFolder = path.length > 0 ? path[path.length - 1]!.id : null
  const back = () => void navigate(inFolder ? { to: "/notes", search: { folder: inFolder } } : { to: "/notes" })

  const saved = sync.state === "off" ? <SyncStatus pill state="off" label={sync.pending ? `Offline · ${sync.pending} saved on this device` : "Saved on this device"} /> : <SyncStatus state="ok" label="Saved" />

  return (
    <div className="flex flex-col gap-3 md:flex-row md:gap-10">
      <div className="flex min-w-0 flex-1 flex-col gap-3">
        <header className="-mx-3 flex items-center gap-1 md:mx-0 md:gap-2.5">
          <button type="button" className="btn btn-ghost" style={{ padding: "0 8px", gap: 2, color: "var(--text-accent)" }} onClick={back}>
            <ChevronLeft size={20} strokeWidth={2} aria-hidden />
            Notes
          </button>
          {pathText ? (
            <button type="button" className="t-meta min-w-0 truncate border-0 bg-transparent p-0 text-left" style={{ cursor: "pointer" }} aria-label={`In ${pathText}. Move to another folder`} onClick={() => setMoving(true)}>
              {pathText}
            </button>
          ) : null}
          <span className="flex-1" />
          <span className="mr-1">{saved}</span>
          {note.locked ? (
            <span className="flex px-1" style={{ color: "var(--ink-muted)" }} title="Locked note" aria-label="Locked note" role="img">
              <Lock size={18} strokeWidth={2} aria-hidden />
            </span>
          ) : null}
          <IconButton plain large label={note.pinned ? "Unpin" : "Pin"} onClick={() => void store.update("notes", note.id, { pinned: !note.pinned })} style={note.pinned ? { color: "var(--text-accent)" } : undefined}>
            {note.pinned ? <Pin size={20} strokeWidth={2} aria-hidden /> : <PinOff size={20} strokeWidth={2} aria-hidden />}
          </IconButton>
          <IconButton plain large label="Reminder" className="md:hidden" onClick={() => setReminding(true)} style={reminder ? { color: "var(--text-accent)" } : undefined}>
            <Bell size={20} strokeWidth={2} aria-hidden />
          </IconButton>
          <IconButton plain large label="More" onClick={() => setMenu(true)}>
            <MoreHorizontal size={20} strokeWidth={2} aria-hidden />
          </IconButton>
          <Button variant="primary" className="hidden md:inline-flex" onClick={() => setReminding(true)}>
            <Bell size={16} strokeWidth={2} aria-hidden />
            Remind me
          </Button>
        </header>
        <span className="t-meta">{editedLabel(note.updated_at, now, timeZone)}</span>
        <div className="flex flex-wrap items-center gap-1.5">
          <TagChips tags={tags} />
          <button type="button" className="btn btn-ghost btn-sm" style={{ color: "var(--text-accent)", padding: "0 8px" }} onClick={() => setTagging(true)}>
            <Hash size={14} strokeWidth={2} aria-hidden />
            {tags.length ? "Edit tags" : "Add tag"}
          </button>
        </div>
        {changingLock ? <p className="pt-6 text-base text-faint">{note.locked ? "Removing the lock…" : "Locking…"}</p> : <NoteEditor noteId={note.id} cryptoKey={note.locked ? key : undefined} onReady={setApi} />}
      </div>

      <aside aria-label="Note details" className="hidden w-[280px] shrink-0 flex-col gap-6 pt-16 md:flex">
        <section className="flex flex-col gap-2.5">
          <SectionLabel>Reminder</SectionLabel>
          {reminder ? (
            <Card className="flex items-center gap-3 p-3.5">
              <span className="tile tile-accent">
                <Bell size={18} strokeWidth={2} aria-hidden />
              </span>
              <span className="flex flex-col gap-0.5">
                <span className="t-body-strong" style={{ fontSize: 14 }}>
                  {dueLabel(reminder.fire_at, true, now, timeZone)}
                </span>
                <span className="t-meta" style={{ fontSize: 12 }}>
                  Fires on every device, even offline
                </span>
              </span>
            </Card>
          ) : (
            <p className="t-meta">No reminder.</p>
          )}
        </section>
      </aside>

      <DueSheet
        key={reminder?.id ?? "none"}
        open={reminding}
        onClose={() => setReminding(false)}
        timeZone={timeZone}
        mode="reminder"
        initial={{ dueAt: reminder?.fire_at ?? null, hasTime: true, reminder: "at" }}
        onSave={(v) => {
          const title = note.title || "Note"
          if (v.dueAt) {
            void setReminder(store, { type: "note", id: note.id, title }, v.dueAt, timeZone)
            emitUi({ type: "notify-prompt", title, fireAt: v.dueAt })
          } else if (reminder) void cancelReminder(store, reminder.id)
        }}
      />
      <NoteActionsSheet
        open={menu}
        onClose={() => setMenu(false)}
        note={note}
        api={api}
        now={now}
        timeZone={timeZone}
        folderLabel={pathText}
        onMove={() => {
          setMenu(false)
          setMoving(true)
        }}
        onTags={() => {
          setMenu(false)
          setTagging(true)
        }}
        onHistory={() => {
          setMenu(false)
          setHistory(true)
        }}
        onLock={() => {
          setMenu(false)
          setLocking(true)
        }}
        onRemoveLock={() => {
          setMenu(false)
          setUnlockConfirm(true)
        }}
        onSaveTemplate={() => {
          setMenu(false)
          setSavingTemplate(true)
        }}
        onToggleFavourite={() => {
          void store.update("notes", note.id, { favourite: !note.favourite })
          setMenu(false)
        }}
        onDelete={() => {
          setMenu(false)
          setConfirming(true)
        }}
        onPdf={(doc) => {
          setMenu(false)
          void printer.print({ title: note.title, edited: editedOnLabel(note.updated_at, timeZone), doc })
        }}
        onPresent={(doc) => {
          setMenu(false)
          setPresentDoc(doc)
          setPresenting(true)
        }}
      />
      <PresentationMode open={presenting} onClose={() => setPresenting(false)} doc={presentDoc} />
      {printer.element}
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
      {tagging ? <TagPickerSheet open onClose={() => setTagging(false)} kind="note" itemId={note.id} /> : null}
      <LockSheet open={locking} onClose={() => setLocking(false)} onLock={lock} />
      <TemplateNameSheet
        open={savingTemplate}
        onClose={() => setSavingTemplate(false)}
        title="Save as template"
        initial={note.title || "My template"}
        submitLabel="Save template"
        onSubmit={async (name) => {
          // Every typed change is in the log before the copy is made.
          await api?.flush()
          const saved = await saveAsTemplate(store, note.id, name)
          setSavingTemplate(false)
          showToast({ message: saved.ok ? `Saved "${name}" as a template` : saved.message })
        }}
      />
      <VersionHistory open={history} onClose={() => setHistory(false)} store={store} noteId={note.id} title={note.title} doc={api?.doc ?? null} timeZone={timeZone} />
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
        The note will open without a PIN on every device you're signed in on.
      </Dialog>
      <Dialog
        open={confirming}
        onClose={() => setConfirming(false)}
        title="Delete this note?"
        actions={
          <>
            <Button variant="ghost" onClick={() => setConfirming(false)}>
              Cancel
            </Button>
            <Button variant="danger" onClick={() => void remove()}>
              Delete note
            </Button>
          </>
        }
      >
        It moves to Trash. You can restore it for 30 days.
      </Dialog>
    </div>
  )
}
