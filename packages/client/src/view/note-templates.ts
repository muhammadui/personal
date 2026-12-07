import { utcToZoned } from "@personal/core"
import { longDateLabel } from "./format"

/** ProseMirror JSON as the note editor (TipTap) reads and writes it. */
export type PmMark = { type: string; attrs?: Record<string, unknown> }
export type PmNode = { type: string; attrs?: Record<string, unknown>; content?: PmNode[]; text?: string; marks?: PmMark[] }

/**
 * Built-in note templates (R0-7). Each builds Tiptap (ProseMirror) JSON for the editor's schema.
 * The web puts it into the open editor; the phone writes it into the note's Y.Doc with
 * `fillFromBuiltIn` (data/templates.ts). Either way it reaches the log and the outbox like any
 * typing. The first line is the title, dated in the user's time zone where it helps. Shared by
 * the web app and the phone app.
 */

export type TemplateId = "blank" | "meeting" | "weekly-review" | "journal" | "cornell" | "daily-planner"

export type NoteTemplate = {
  id: TemplateId
  name: string
  /** Builds the content for a new note, or null for Blank. */
  build: (now: Date, timeZone: string) => PmNode | null
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"]

const text = (t: string): PmNode => ({ type: "text", text: t })
const para = (t = ""): PmNode => (t ? { type: "paragraph", content: [text(t)] } : { type: "paragraph" })
const heading = (t: string): PmNode => ({ type: "heading", attrs: { level: 2 }, content: [text(t)] })
const bullets = (...items: string[]): PmNode => ({ type: "bulletList", content: items.map((i) => ({ type: "listItem", content: [para(i)] })) })
const numbered = (...items: string[]): PmNode => ({ type: "orderedList", attrs: { start: 1 }, content: items.map((i) => ({ type: "listItem", content: [para(i)] })) })
const checklist = (...items: string[]): PmNode => ({ type: "taskList", content: items.map((i) => ({ type: "taskItem", attrs: { checked: false }, content: [para(i)] })) })
const doc = (...content: PmNode[]): PmNode => ({ type: "doc", content })
/** A table with a header row and `rows` empty rows under it. */
const table = (headers: string[], rows: number): PmNode => ({
  type: "table",
  content: [
    { type: "tableRow", content: headers.map((h) => ({ type: "tableHeader", content: [para(h)] })) },
    ...Array.from({ length: rows }, () => ({ type: "tableRow", content: headers.map(() => ({ type: "tableCell", content: [para()] })) })),
  ],
})

/** "28 November" in the time zone. */
function dayMonth(date: Date, timeZone: string): string {
  const z = utcToZoned(date, timeZone)
  return `${z.day} ${MONTHS[z.month - 1]}`
}

/** "23 November": the Monday of the week containing `now`, in the time zone. */
export function weekStartLabel(now: Date, timeZone: string): string {
  const z = utcToZoned(now, timeZone)
  const back = (z.weekday + 6) % 7
  const monday = new Date(Date.UTC(z.year, z.month - 1, z.day - back))
  return `${monday.getUTCDate()} ${MONTHS[monday.getUTCMonth()]}`
}

export const NOTE_TEMPLATES: readonly NoteTemplate[] = [
  { id: "blank", name: "Blank", build: () => null },
  {
    id: "meeting",
    name: "Meeting",
    build: (now, tz) =>
      doc(para(`Meeting, ${dayMonth(now, tz)}`), heading("Attendees"), bullets(""), heading("Agenda"), numbered(""), heading("Notes"), para(), heading("Decisions"), bullets(""), heading("Action items"), checklist("")),
  },
  {
    id: "weekly-review",
    name: "Weekly review",
    build: (now, tz) =>
      doc(para(`Weekly review, week of ${weekStartLabel(now, tz)}`), heading("Wins"), bullets(""), heading("What didn't go to plan"), bullets(""), heading("What I learned"), bullets(""), heading("Priorities for next week"), checklist("")),
  },
  {
    id: "journal",
    name: "Journal",
    build: (now, tz) => doc(para(longDateLabel(now, tz)), heading("Grateful for"), bullets(""), heading("What happened today"), para(), heading("On my mind"), para(), heading("Tomorrow"), checklist("")),
  },
  {
    id: "cornell",
    name: "Cornell notes",
    // The classic layout: cues on the left, notes on the right, a summary underneath.
    build: (now, tz) => doc(para(`Cornell notes, ${dayMonth(now, tz)}`), table(["Questions and key words", "Notes"], 3), heading("Summary"), para()),
  },
  {
    id: "daily-planner",
    name: "Daily planner",
    build: (now, tz) =>
      doc(para(`Plan for ${longDateLabel(now, tz)}`), heading("Top three"), checklist("", "", ""), heading("Schedule"), bullets("Morning: ", "Afternoon: ", "Evening: "), heading("Other tasks"), checklist(""), heading("Notes"), para()),
  },
]

export function templateById(id: TemplateId): NoteTemplate {
  const t = NOTE_TEMPLATES.find((x) => x.id === id)
  if (!t) throw new Error(`Unknown template ${id}`)
  return t
}
