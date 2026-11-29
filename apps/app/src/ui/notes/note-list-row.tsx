import { Link } from "@tanstack/react-router"
import { BookOpen, FileText, Lock, Pin, Presentation } from "lucide-react"
import type { Stored } from "@personal/client"
import { coverFor, firstLine, isNotebook, relativeTime, snippet } from "@personal/client"
import { tagText } from "../tags/tag-chips"

/** A note in the Recent list on phones (PhoneNotes.dc.html). */
export function NoteListRow({
  note,
  now,
  timeZone,
  className,
  folder,
  tags,
}: {
  note: Stored<"notes">
  now: Date
  timeZone: string
  className?: string
  /** Folder name, shown before the preview. */
  folder?: string | undefined
  tags?: Stored<"tags">[] | undefined
}) {
  const tagLine = tagText(tags)
  const book = isNotebook(note)
  const whiteboard = note.kind === "whiteboard"
  const title = note.title || (book ? (whiteboard ? "Untitled whiteboard" : "Untitled notebook") : firstLine(note.plain_text ?? "") || "Untitled")
  const preview = note.locked ? "Locked" : book ? (whiteboard ? "Whiteboard" : "Notebook") : snippet(note.plain_text ?? "") || "No text yet"
  const cover = book && !whiteboard && !note.locked ? coverFor(note.cover) : null
  return (
    <Link to="/notes/$noteId" params={{ noteId: note.id }} className={`task ${className ?? ""}`} style={{ textDecoration: "none", color: "inherit" }}>
      <span className={`tile ${note.locked ? "tile-navy" : ""}`} style={cover ? { background: `var(--${cover.token})`, color: `var(--${cover.text})` } : undefined}>
        {note.locked ? (
          <Lock size={18} strokeWidth={2} aria-hidden />
        ) : note.pinned ? (
          <Pin size={18} strokeWidth={2} aria-hidden />
        ) : whiteboard ? (
          <Presentation size={18} strokeWidth={2} aria-hidden />
        ) : book ? (
          <BookOpen size={18} strokeWidth={2} aria-hidden />
        ) : (
          <FileText size={18} strokeWidth={2} aria-hidden />
        )}
      </span>
      <span className="task-body">
        <span className="t-body-strong truncate">{title}</span>
        <span className="t-meta truncate" style={{ fontSize: 12 }}>
          {folder ? `${folder} · ` : null}
          {tagLine ? <span style={{ color: "var(--text-accent)" }}>{tagLine} · </span> : null}
          {preview}
        </span>
      </span>
      <span className="t-meta whitespace-nowrap" style={{ fontSize: 12 }}>
        {relativeTime(note.updated_at, now, timeZone)}
      </span>
    </Link>
  )
}
