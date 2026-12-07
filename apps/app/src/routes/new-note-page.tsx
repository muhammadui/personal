import { useNavigate } from "@tanstack/react-router"
import { useEffect, useRef } from "react"
import { addNote } from "@personal/client"
import { useStore } from "../data/session"

/**
 * `/notes/new` (R0-6 Quick note): makes a blank note and opens it, ready to type. The installed
 * app's "New note" shortcut (PWA manifest `shortcuts`, long-press or right-click the app icon)
 * opens this address. Replaces itself in history, so Back leaves the note, not a second blank one.
 */
export function NewNotePage() {
  const store = useStore()
  const navigate = useNavigate()
  const started = useRef(false)

  useEffect(() => {
    // Once per visit, also under React's development double effects.
    if (started.current) return
    started.current = true
    addNote(store).then(
      (id) => navigate({ to: "/notes/$noteId", params: { noteId: id }, replace: true }),
      (e: unknown) => {
        console.error("Could not make a note", e)
        void navigate({ to: "/notes", replace: true })
      },
    )
  }, [store, navigate])

  return null
}
