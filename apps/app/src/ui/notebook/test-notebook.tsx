import { addPage, addStroke, createNotebook, openPageDoc, PAGE_LOCAL, type Store } from "@personal/client"
import { INK_EPOCH_MS, type StrokeV1 } from "@personal/core"
import { Button } from "@personal/ui"
import { useNavigate } from "@tanstack/react-router"
import { useState } from "react"
import { useOptionalStore } from "../../data/session"

/** A handwriting-like stroke: a short wavy word of `n` points at (x, y) in units. */
function word(x: number, y: number, n: number, seed: number): StrokeV1 {
  const points = Array.from({ length: n }, (_, i) => ({
    x: x + i * 22,
    y: y + Math.round(Math.sin(i * 0.9 + seed) * 90),
    p: 0.35 + 0.3 * Math.abs(Math.sin(i * 0.4 + seed)),
    t: i * 9,
  }))
  return { tool: "pen", colour: seed % 5 === 0 ? 1 : 0, width: 44, opacity: 255, renderVersion: 1, t0: Date.now() - INK_EPOCH_MS, durationMs: n * 9, pressure: true, time: true, points }
}

/** Fill one page with `count` strokes in lines of words (the plan's 2,000-stroke benchmark page). */
async function fillPage(store: Store, pageId: string, count: number): Promise<void> {
  const open = openPageDoc(store, pageId)
  await open.ready
  open.doc.transact(() => {
    for (let i = 0; i < count; i++) {
      const col = i % 20
      const row = Math.floor(i / 20)
      addStroke(open.doc, word(600 + col * 560, 1400 + row * 150, 20 + (i % 12), i))
    }
  }, PAGE_LOCAL)
  await open.saved()
  open.close()
}

/** /dev/ui: make a notebook whose first page holds 2,000 strokes, to check the performance budget by hand. */
export function TestNotebookButton() {
  const store = useOptionalStore()
  const navigate = useNavigate()
  const [busy, setBusy] = useState(false)
  return (
    <Button
      busy={busy}
      disabled={!store}
      onClick={async () => {
        if (!store) return
        setBusy(true)
        try {
          const { noteId, pageId } = await createNotebook(store, { title: "Test notebook (2,000 strokes)", paper: "lined" })
          await fillPage(store, pageId, 2000)
          for (let i = 0; i < 2; i++) {
            const r = await addPage(store, noteId)
            if (r.ok) await fillPage(store, r.value, 300)
          }
          void navigate({ to: "/notes/$noteId", params: { noteId } })
        } finally {
          setBusy(false)
        }
      }}
    >
      Generate test notebook
    </Button>
  )
}
