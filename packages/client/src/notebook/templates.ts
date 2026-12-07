import { CURRENT_RENDER_VERSION, inkColourIndex, rankBetween, UNITS_PER_PT, type StrokeV1 } from "@personal/core"
import type * as Y from "yjs"
import { newSticky, newTextBox, STICKY_COLOURS } from "./items"
import { addItem, addStroke, PAGE_LOCAL, topItemZ } from "./page-doc"
import { ellipsePoints, shapeStroke, type RecognisedShape } from "./render/shapes"
import { PEN_WIDTH_PT } from "./render/tools"

/**
 * Whiteboard templates (R1-8): ready-made layouts of sticky notes, text and shape strokes, added
 * to the board like anything you place yourself (so they merge, undo and erase the same way).
 * Coordinates below are in points from the template's top-left corner.
 */

export type WhiteboardTemplateId = "blank" | "brainstorm" | "kanban" | "mind-map" | "weekly"

export const WHITEBOARD_TEMPLATES: readonly { id: WhiteboardTemplateId; label: string; description: string }[] = [
  { id: "blank", label: "Blank", description: "An empty board." },
  { id: "brainstorm", label: "Brainstorm", description: "A topic in the middle with sticky notes around it." },
  { id: "kanban", label: "Kanban", description: "To do, Doing and Done columns." },
  { id: "mind-map", label: "Mind map", description: "A main idea with four branches." },
  { id: "weekly", label: "Weekly plan", description: "A box for each day of the week." },
]

type XY = { x: number; y: number }
const u = (pt: number) => Math.round(pt * UNITS_PER_PT)

function lineStyle(colourToken: string, widthPt: number): StrokeV1 {
  const colour = inkColourIndex(colourToken)
  return {
    tool: "line",
    colour: colour >= 0 ? colour : 0,
    rgba: null,
    width: u(widthPt),
    opacity: 255,
    renderVersion: CURRENT_RENDER_VERSION,
    t0: 0,
    durationMs: 0,
    pressure: false,
    time: false,
    points: [],
  }
}

/** The size of each template, in points (to centre it on the view). */
export function templateSize(id: WhiteboardTemplateId): { w: number; h: number } {
  switch (id) {
    case "brainstorm":
      return { w: 760, h: 560 }
    case "kanban":
      return { w: 900, h: 620 }
    case "mind-map":
      return { w: 860, h: 520 }
    case "weekly":
      return { w: 1060, h: 640 }
    default:
      return { w: 0, h: 0 }
  }
}

/**
 * Add a template's content with its top-left corner at `origin` (units), in one transaction
 * (one Undo step). Blank adds nothing.
 */
export function applyTemplate(doc: Y.Doc, id: WhiteboardTemplateId, origin: XY): void {
  if (id === "blank") return
  const at = (xPt: number, yPt: number): XY => ({ x: origin.x + u(xPt), y: origin.y + u(yPt) })
  const grey = lineStyle("ink-grey", PEN_WIDTH_PT[2])
  const ink = lineStyle("ink", PEN_WIDTH_PT[2])
  let z = topItemZ(doc)
  const nextZ = () => {
    const current = z
    z = rankBetween(z, null) ?? z
    return current
  }
  const shape = (s: RecognisedShape, like: StrokeV1) => void addStroke(doc, shapeStroke(s, like))
  const rect = (x: number, y: number, w: number, h: number, like = grey) =>
    shape({ kind: "rect", closed: true, points: [at(x, y), at(x + w, y), at(x + w, y + h), at(x, y + h)] }, like)
  const text = (x: number, y: number, s: string, fontPt: number, widthPt = 200) => addItem(doc, newTextBox(at(x, y), nextZ(), "ink", s, fontPt, widthPt))
  const sticky = (xc: number, yc: number, colour: number, s = "") => addItem(doc, newSticky(at(xc, yc), nextZ(), STICKY_COLOURS[colour % STICKY_COLOURS.length]!.token, s))

  doc.transact(() => {
    switch (id) {
      case "brainstorm": {
        const c = { x: 380, y: 280 }
        const centre = at(c.x, c.y)
        shape({ kind: "ellipse", closed: true, points: ellipsePoints(centre.x, centre.y, u(130), u(60)) }, ink)
        text(c.x - 100, c.y + 8, "Topic", 24, 200)
        const ring = [
          [80, 90],
          [380, 70],
          [680, 90],
          [80, 470],
          [380, 490],
          [680, 470],
        ] as const
        ring.forEach(([x, y], i) => sticky(x, y, i))
        break
      }
      case "kanban": {
        const cols = ["To do", "Doing", "Done"]
        cols.forEach((name, i) => {
          const x = i * 300
          rect(x, 0, 280, 620)
          text(x + 20, 40, name, 22, 240)
        })
        sticky(140, 160, 0, "First task")
        break
      }
      case "mind-map": {
        const c = { x: 430, y: 260 }
        const centre = at(c.x, c.y)
        shape({ kind: "ellipse", closed: true, points: ellipsePoints(centre.x, centre.y, u(120), u(55)) }, ink)
        text(c.x - 90, c.y + 8, "Main idea", 22, 180)
        const branches = [
          [90, 60],
          [770, 60],
          [90, 460],
          [770, 460],
        ] as const
        for (const [x, y] of branches) {
          const toward = { x: x < c.x ? c.x - 110 : c.x + 110, y: y < c.y ? c.y - 35 : c.y + 35 }
          shape({ kind: "line", closed: false, points: [at(toward.x, toward.y), at(x < c.x ? x + 70 : x - 70, y + (y < c.y ? 20 : -20))] }, grey)
          text(x - 60, y + 6, "Idea", 18, 140)
        }
        break
      }
      case "weekly": {
        const days = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday", "Notes"]
        days.forEach((name, i) => {
          const x = (i % 4) * 265
          const y = Math.floor(i / 4) * 320
          rect(x, y, 250, 300)
          text(x + 16, y + 32, name, 18, 220)
        })
        break
      }
    }
  }, PAGE_LOCAL)
}
