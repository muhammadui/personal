import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react"
import { QuickAddSheet, type QuickAddKind } from "../quick-add/quick-add-sheet"

type Ctx = { openQuickAdd: (kind?: QuickAddKind) => void }

const QuickAddContext = createContext<Ctx | null>(null)

/** Owns the quick add sheet (PhoneCapture) so the FAB and other screens can open it. `enabled` once signed in. */
export function QuickAddProvider({ children, enabled }: { children: ReactNode; enabled: boolean }) {
  const [open, setOpen] = useState(false)
  const [kind, setKind] = useState<QuickAddKind>("task")
  // A new key each time it opens, so an untouched reminder time follows the clock.
  const [session, setSession] = useState(0)
  const openQuickAdd = useCallback((next: QuickAddKind = "task") => {
    setKind(next)
    setSession((s) => s + 1)
    setOpen(true)
  }, [])
  const value = useMemo(() => ({ openQuickAdd }), [openQuickAdd])
  return (
    <QuickAddContext.Provider value={value}>
      {children}
      {enabled ? <QuickAddSheet key={session} open={open} initialKind={kind} onClose={() => setOpen(false)} /> : null}
    </QuickAddContext.Provider>
  )
}

export function useQuickAdd(): Ctx {
  const ctx = useContext(QuickAddContext)
  if (!ctx) throw new Error("useQuickAdd outside QuickAddProvider")
  return ctx
}
