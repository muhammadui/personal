import { NoteCard, type NoteColour } from "@personal/ui"
import { Link } from "@tanstack/react-router"
import { BookOpen, Lock, Pin, Presentation, Star } from "lucide-react"
import type { Stored } from "@personal/client"
import { coverFor, editedLabel, firstLine, isNotebook, snippet } from "@personal/client"
import { tagText } from "../tags/tag-chips"

const COLOURS = new Set<NoteColour>(["lilac", "sand", "mint", "blue", "navy"])

/** A note as a `.note-card` (grids on desktop, pinned notes on phones). Locked notes are navy with no preview. */
export function NoteGridCard({
  note,
  now,
  timeZone,
  compact = false,
  className,
  folder,
  tags,
}: {
  note: Stored<"notes">
  now: Date
  timeZone: string
  compact?: boolean
  className?: string
  /** Folder path as shown above the title, e.g. "Work · Meetings". */
  folder?: string | undefined
  tags?: Stored<"tags">[] | undefined
}) {
  const tagLine = tagText(tags)
  if (note.locked) {
    return (
      <NoteCard
        colour="navy"
        compact={compact}
        title={note.title || "Locked note"}
        preview={
          <span className="lock-lines" aria-hidden>
            <span className="lock-line" style={{ width: "90%" }} />
            <span className="lock-line" style={{ width: "66%" }} />
            <span className="lock-line" style={{ width: "78%" }} />
          </span>
        }
        meta="Locked · unlock with PIN"
        eyebrow={folder}
        eyebrowIcon={<Lock size={16} strokeWidth={2} aria-hidden style={{ color: "var(--ink-on-brand)" }} />}
        render={({ className: cls, children }) => (
          <Link to="/notes/$noteId" params={{ noteId: note.id }} className={`${cls} ${className ?? ""}`} style={compact ? { minHeight: 0 } : undefined}>
            {children}
          </Link>
        )}
      />
    )
  }
  if (isNotebook(note)) {
    const whiteboard = note.kind === "whiteboard"
    const cover = coverFor(note.cover)
    const label = whiteboard ? "Whiteboard" : "Notebook"
    return (
      <NoteCard
        colour="plain"
        compact={compact}
        title={note.title || (whiteboard ? "Untitled whiteboard" : "Untitled notebook")}
        preview={
          <span className="nb-cover" aria-hidden style={whiteboard ? { background: "var(--surface-sunken)", color: "var(--ink-muted)" } : { background: `var(--${cover.token})`, color: `var(--${cover.text})` }}>
            {whiteboard ? null : <span className="nb-cover-spine" />}
            {whiteboard ? <Presentation size={20} strokeWidth={2} /> : <BookOpen size={20} strokeWidth={2} style={{ marginLeft: 8 }} />}
          </span>
        }
        eyebrow={folder}
        meta={`${label} · ${editedLabel(note.updated_at, now, timeZone)}${tagLine ? ` · ${tagLine}` : ""}`}
        eyebrowIcon={note.pinned ? <Pin size={16} strokeWidth={2} aria-hidden style={{ color: "var(--text-accent)" }} /> : note.favourite ? <Star size={16} strokeWidth={2} aria-hidden /> : undefined}
        render={({ className: cls, children }) => (
          <Link to="/notes/$noteId" params={{ noteId: note.id }} className={`${cls} ${className ?? ""}`} style={compact ? { minHeight: 0 } : undefined}>
            {children}
          </Link>
        )}
      />
    )
  }
  const colour: NoteColour = note.colour && COLOURS.has(note.colour as NoteColour) ? (note.colour as NoteColour) : note.pinned ? "lilac" : "plain"
  return (
    <NoteCard
      colour={colour}
      compact={compact}
      title={note.title || firstLine(note.plain_text ?? "") || "Untitled"}
      preview={snippet(note.plain_text ?? "", 220) || undefined}
      eyebrow={folder}
      meta={tagLine ? `${editedLabel(note.updated_at, now, timeZone)} · ${tagLine}` : editedLabel(note.updated_at, now, timeZone)}
      eyebrowIcon={note.pinned ? <Pin size={16} strokeWidth={2} aria-hidden style={{ color: "var(--text-accent)" }} /> : note.favourite ? <Star size={16} strokeWidth={2} aria-hidden /> : undefined}
      render={({ className: cls, children }) => (
        <Link to="/notes/$noteId" params={{ noteId: note.id }} className={`${cls} ${className ?? ""}`} style={compact ? { minHeight: 0 } : undefined}>
          {children}
        </Link>
      )}
    />
  )
}
