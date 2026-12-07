import { addNote } from "@personal/client"
import { useRouter } from "expo-router"
import { useEffect } from "react"
import { useSession } from "../session/session-provider"
import { onQuickNote, takeQuickNote } from "./quick-note"

/**
 * Carries out a quick-note request from the app shortcut (R0-6): makes a blank note and opens it;
 * the editor puts the cursor in an empty note. Mounted once the session is ready, like
 * ReminderOpener: a request that started the app is taken at once, later ones arrive as events.
 */
export function QuickNoteOpener() {
  const router = useRouter()
  const { store } = useSession()

  useEffect(() => {
    let live = true
    const open = () => {
      if (!takeQuickNote()) return
      addNote(store).then(
        (id) => {
          if (live) router.push(`/note/${id}`)
        },
        (e: unknown) => console.error("[quick note] Could not make a note", e),
      )
    }
    open()
    const off = onQuickNote(open)
    return () => {
      live = false
      off()
    }
  }, [router, store])

  return null
}
