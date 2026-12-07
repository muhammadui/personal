import { INK_EPOCH_MS, type StrokeV1 } from "@personal/core"
import type { Store } from "../data/store"
import { addPage, createNotebook, openPageDoc } from "./notebook"
import { addStroke, PAGE_LOCAL } from "./page-doc"

/**
 * The performance benchmark notebook (plan section 11, "Generate test notebook"): a first page of
 * 2,000 handwriting-like strokes and two pages of 300. For the dev screens of the web and the
 * phone only; it writes through the ordinary store and page docs.
 */

/** A handwriting-like stroke: a short wavy word of `n` points at (x, y) in units. */
export function testWord(x: number, y: number, n: number, seed: number): StrokeV1 {
  const points = Array.from({ length: n }, (_, i) => ({
    x: x + i * 22,
    y: y + Math.round(Math.sin(i * 0.9 + seed) * 90),
    p: 0.35 + 0.3 * Math.abs(Math.sin(i * 0.4 + seed)),
    t: i * 9,
  }))
  return { tool: "pen", colour: seed % 5 === 0 ? 1 : 0, width: 44, opacity: 255, renderVersion: 1, t0: Date.now() - INK_EPOCH_MS, durationMs: n * 9, pressure: true, time: true, points }
}

/** Fill one page with `count` strokes in lines of words. */
export async function fillTestPage(store: Store, pageId: string, count: number): Promise<void> {
  const open = openPageDoc(store, pageId)
  await open.ready
  open.doc.transact(() => {
    for (let i = 0; i < count; i++) {
      const col = i % 20
      const row = Math.floor(i / 20)
      addStroke(open.doc, testWord(600 + col * 560, 1400 + row * 150, 20 + (i % 12), i))
    }
  }, PAGE_LOCAL)
  await open.saved()
  open.close()
}

/** Make the benchmark notebook; returns its note id. */
export async function generateTestNotebook(store: Store): Promise<string> {
  const { noteId, pageId } = await createNotebook(store, { title: "Test notebook (2,000 strokes)", paper: "lined" })
  await fillTestPage(store, pageId, 2000)
  for (let i = 0; i < 2; i++) {
    const r = await addPage(store, noteId)
    if (r.ok) await fillTestPage(store, r.value, 300)
  }
  return noteId
}
