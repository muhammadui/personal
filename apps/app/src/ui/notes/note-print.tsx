import { useCallback, useEffect, useRef, useState, type ReactNode } from "react"
import { createPortal, flushSync } from "react-dom"
import { NoteBlocks } from "./note-doc-view"
import { markdownFileName, type PmNode } from "./note-markdown"
import { splitTitle } from "./note-sections"

/**
 * "Export as PDF" (PhoneExport.dc.html). The note is rendered into a print-only element and the
 * browser's own print dialog does the rest: "Save as PDF" on desktop, "Save to Files" or Share
 * from the iPhone print sheet. See docs/decisions.md for why this beats building the file in JS.
 *
 * Printing works offline (fonts are self-hosted) and only reads what the open editor shows, so a
 * locked note can be exported only while it is unlocked.
 */

export type PrintJob = { title: string; edited: string; doc: PmNode }

/** How long to wait for the fonts before printing anyway (a user gesture must not go stale). */
const FONT_WAIT_MS = 400

async function fontsReady(): Promise<void> {
  const fonts = typeof document !== "undefined" ? document.fonts : undefined
  if (!fonts) return
  const loads = Promise.all([
    fonts.load('400 17px "Plus Jakarta Sans Variable"'),
    fonts.load('800 32px "Plus Jakarta Sans Variable"'),
    fonts.load('400 14px "JetBrains Mono"'),
  ]).catch((e: unknown) => console.error("Fonts did not load for printing", e))
  await Promise.race([loads, new Promise((resolve) => setTimeout(resolve, FONT_WAIT_MS))])
}

function PrintableNote({ job }: { job: PrintJob }) {
  const { title, body } = splitTitle(job.doc, job.title)
  return (
    <div className="print-root" aria-hidden="true">
      <article className="note-doc">
        <h1 className="t-title1">{title}</h1>
        <p className="t-meta note-print-meta">{job.edited}</p>
        <NoteBlocks nodes={body} />
      </article>
    </div>
  )
}

/**
 * Returns `print(job)` and the element to render (a portal into <body>). The page is switched to
 * the light theme while printing so the PDF is dark text on white, then put back.
 */
export function useNotePrint(onError: (message: string) => void): { print: (job: PrintJob) => Promise<void>; element: ReactNode } {
  const [job, setJob] = useState<PrintJob | null>(null)
  const restoreRef = useRef<(() => void) | null>(null)

  useEffect(() => () => restoreRef.current?.(), [])

  const print = useCallback(
    async (next: PrintJob) => {
      restoreRef.current?.()
      if (typeof window.print !== "function") {
        onError("This browser can't print. Use Markdown or Plain text instead.")
        return
      }
      flushSync(() => setJob(next))
      const html = document.documentElement
      const prevTheme = html.dataset.theme
      const prevTitle = document.title
      let restored = false
      const restore = () => {
        if (restored) return
        restored = true
        restoreRef.current = null
        window.removeEventListener("afterprint", restore)
        window.removeEventListener("pointerdown", restore, true)
        window.removeEventListener("keydown", restore, true)
        document.body.classList.remove("is-printing")
        if (prevTheme === undefined) delete html.dataset.theme
        else html.dataset.theme = prevTheme
        document.title = prevTitle
      }
      restoreRef.current = restore
      html.dataset.theme = "light"
      document.body.classList.add("is-printing")
      // Browsers suggest the page title as the PDF's file name.
      document.title = markdownFileName(next.title).replace(/\.md$/, "")
      await fontsReady()
      // Put things back when printing ends. WebKit in the desktop app does not always send
      // `afterprint`, so the next click or key press after the dialog closes does it too.
      window.addEventListener("afterprint", restore)
      window.addEventListener("pointerdown", restore, true)
      window.addEventListener("keydown", restore, true)
      try {
        // In the desktop app on macOS, window.print() asks the shell and returns a Promise.
        const result: unknown = window.print()
        if (result instanceof Promise) await result
      } catch (e) {
        console.error("Could not print", e)
        restore()
        onError("Couldn't open printing. If you use the desktop app, update it and try again.")
      }
    },
    [onError],
  )

  return { print, element: job ? createPortal(<PrintableNote job={job} />, document.body) : null }
}
