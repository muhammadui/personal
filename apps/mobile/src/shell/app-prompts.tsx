import { createContext, useContext, type ReactNode } from "react"

/** Ways a signed-in screen can ask the shell to show the email code screen or sign in again. */
export type AppPrompts = { openVerify: () => void; openSignIn: () => void }

const PromptsContext = createContext<AppPrompts | null>(null)

export function AppPromptsProvider({ value, children }: { value: AppPrompts; children: ReactNode }) {
  return <PromptsContext.Provider value={value}>{children}</PromptsContext.Provider>
}

export function useAppPrompts(): AppPrompts {
  const ctx = useContext(PromptsContext)
  if (!ctx) throw new Error("useAppPrompts outside AppPromptsProvider")
  return ctx
}
