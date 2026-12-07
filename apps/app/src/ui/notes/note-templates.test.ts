import { Editor, getSchema } from "@tiptap/core"
import Collaboration from "@tiptap/extension-collaboration"
import { prosemirrorJSONToYDoc, yXmlFragmentToProseMirrorRootNode } from "@tiptap/y-tiptap"
import { afterEach, describe, expect, it } from "vitest"
import * as Y from "yjs"
import { copyDocContent, docPlainText, fillFromBuiltIn } from "@personal/client"
import { firstLine } from "@personal/client"
import { applyTemplate } from "./apply-template"
import { noteExtensions } from "./note-extensions"
import { blockText } from "./note-sections"
import { NOTE_TEMPLATES, templateById, weekStartLabel, type TemplateId } from "./note-templates"

const LAGOS = "Africa/Lagos"
// Saturday 28 Nov 2026, 10:00 in Lagos.
const now = new Date("2026-11-28T09:00:00Z")
const schema = getSchema(noteExtensions)

const TITLES: Record<Exclude<TemplateId, "blank">, string> = {
  meeting: "Meeting, 28 November",
  "weekly-review": "Weekly review, week of 23 November",
  journal: "Saturday, 28 November",
  cornell: "Cornell notes, 28 November",
  "daily-planner": "Plan for Saturday, 28 November",
}

const HEADINGS: Record<Exclude<TemplateId, "blank">, string[]> = {
  meeting: ["Attendees", "Agenda", "Notes", "Decisions", "Action items"],
  "weekly-review": ["Wins", "What didn't go to plan", "What I learned", "Priorities for next week"],
  journal: ["Grateful for", "What happened today", "On my mind", "Tomorrow"],
  cornell: ["Summary"],
  "daily-planner": ["Top three", "Schedule", "Other tasks", "Notes"],
}

describe("note templates", () => {
  it("offers the six templates in order", () => {
    expect(NOTE_TEMPLATES.map((t) => t.name)).toEqual(["Blank", "Meeting", "Weekly review", "Journal", "Cornell notes", "Daily planner"])
    expect(templateById("blank").build(now, LAGOS)).toBeNull()
  })

  for (const id of Object.keys(TITLES) as (keyof typeof TITLES)[]) {
    describe(id, () => {
      const content = templateById(id).build(now, LAGOS)!

      it("is valid content for the note editor's schema", () => {
        expect(() => schema.nodeFromJSON(content).check()).not.toThrow()
      })

      it("starts with a dated title line and has its sections as headings", () => {
        const [first, ...rest] = content.content!
        expect(first!.type).toBe("paragraph")
        expect(blockText(first!)).toBe(TITLES[id])
        expect(rest.filter((b) => b.type === "heading").map(blockText)).toEqual(HEADINGS[id])
      })

      it("written straight into Yjs (the phone's way), reads back as the same note as through the editor", () => {
        const viaEditor = prosemirrorJSONToYDoc(schema, content, "default")
        const direct = new Y.Doc()
        expect(fillFromBuiltIn(direct, content).ok).toBe(true)
        const read = (d: Y.Doc) => yXmlFragmentToProseMirrorRootNode(d.getXmlFragment("default"), schema).toJSON() as unknown
        expect(read(direct)).toEqual(read(viaEditor))
        expect(read(direct)).toEqual(schema.nodeFromJSON(content).toJSON())
      })

      it("survives the trip through Yjs, and the note title comes out right", () => {
        const ydoc = prosemirrorJSONToYDoc(schema, content, "default")
        const text = docPlainText(ydoc)
        expect(firstLine(text)).toBe(TITLES[id])
        for (const h of HEADINGS[id]) expect(text).toContain(h)
      })
    })
  }

  it("Cornell notes is a two-column table (cues, notes) with a header row, then a summary", () => {
    const content = templateById("cornell").build(now, LAGOS)!
    const tableNode = content.content![1]!
    expect(tableNode.type).toBe("table")
    const [head, ...rows] = tableNode.content!
    expect(head!.content!.map((c) => c.type)).toEqual(["tableHeader", "tableHeader"])
    expect(head!.content!.map(blockText)).toEqual(["Questions and key words", "Notes"])
    expect(rows.length).toBeGreaterThan(0)
    for (const r of rows) expect(r.content!.map((c) => c.type)).toEqual(["tableCell", "tableCell"])
    const text = docPlainText(prosemirrorJSONToYDoc(schema, content, "default"))
    expect(text).toContain("Questions and key words")
    expect(text).toContain("Notes")
  })

  it("uses the user's time zone for the date", () => {
    // 23:30 on Saturday in UTC is already Sunday in Lagos.
    const late = new Date("2026-11-28T23:30:00Z")
    expect(blockText(templateById("journal").build(late, LAGOS)!.content![0]!)).toBe("Sunday, 29 November")
    expect(blockText(templateById("journal").build(late, "UTC")!.content![0]!)).toBe("Saturday, 28 November")
  })
})

describe("weekStartLabel", () => {
  it("gives the Monday of the week, across month ends", () => {
    expect(weekStartLabel(new Date("2026-11-23T09:00:00Z"), LAGOS)).toBe("23 November") // Monday
    expect(weekStartLabel(new Date("2026-11-29T09:00:00Z"), LAGOS)).toBe("23 November") // Sunday
    expect(weekStartLabel(new Date("2026-12-02T09:00:00Z"), LAGOS)).toBe("30 November")
    expect(weekStartLabel(new Date("2027-01-01T09:00:00Z"), LAGOS)).toBe("28 December")
  })
})

describe("applyTemplate", () => {
  let editor: Editor | null = null
  afterEach(() => {
    editor?.destroy()
    editor = null
  })

  const open = (ydoc: Y.Doc) => {
    editor = new Editor({ element: document.createElement("div"), extensions: [...noteExtensions, Collaboration.configure({ document: ydoc, field: "default" })] })
    return editor
  }

  it("writes the template into the note's Y.Doc, like typing", () => {
    const ydoc = new Y.Doc()
    const updates: Uint8Array[] = []
    ydoc.on("update", (u: Uint8Array) => updates.push(u))
    const e = open(ydoc)
    expect(applyTemplate(e, templateById("meeting"), now, LAGOS)).toBe(true)
    expect(updates.length).toBeGreaterThan(0)
    // Another device that applies the same updates sees the same note.
    const other = new Y.Doc()
    for (const u of updates) Y.applyUpdate(other, u)
    expect(firstLine(docPlainText(other))).toBe("Meeting, 28 November")
    expect(docPlainText(other)).toContain("Action items")
  })

  it("never replaces text that is already there", () => {
    const ydoc = new Y.Doc()
    const e = open(ydoc)
    e.commands.setContent({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Mine" }] }] })
    expect(applyTemplate(e, templateById("journal"), now, LAGOS)).toBe(false)
    expect(docPlainText(ydoc)).toBe("Mine")
  })

  it("Blank changes nothing", () => {
    const ydoc = new Y.Doc()
    const e = open(ydoc)
    expect(applyTemplate(e, templateById("blank"), now, LAGOS)).toBe(false)
    expect(docPlainText(ydoc)).toBe("")
  })
})

describe("your own templates (R0-7)", () => {
  it("a copied doc opens in the editor with the same content and formatting", () => {
    const content = {
      type: "doc",
      content: [
        { type: "paragraph", content: [{ type: "text", text: "Standup" }] },
        { type: "paragraph", content: [{ type: "text", text: "Blockers", marks: [{ type: "bold" }] }, { type: "text", text: " and help" }] },
        { type: "taskList", content: [{ type: "taskItem", attrs: { checked: true }, content: [{ type: "paragraph", content: [{ type: "text", text: "Ship it" }] }] }] },
      ],
    }
    const template = prosemirrorJSONToYDoc(schema, content, "default")
    const note = new Y.Doc()
    copyDocContent(template, note)
    const editor = new Editor({ element: document.createElement("div"), extensions: [...noteExtensions, Collaboration.configure({ document: note, field: "default" })] })
    try {
      // The editor adds an empty paragraph after a list (its trailing-node rule); the rest is the template.
      const blocks = editor.getJSON().content ?? []
      expect(blocks.slice(0, 3)).toEqual((schema.nodeFromJSON(content).toJSON() as { content: unknown[] }).content)
      expect(blocks.slice(3)).toEqual([{ type: "paragraph" }])
    } finally {
      editor.destroy()
    }
  })
})
