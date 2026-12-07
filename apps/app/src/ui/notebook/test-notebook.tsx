import { generateTestNotebook } from "@personal/client"
import { Button } from "@personal/ui"
import { useNavigate } from "@tanstack/react-router"
import { useState } from "react"
import { useOptionalStore } from "../../data/session"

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
          const noteId = await generateTestNotebook(store)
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
