import { isQuickNoteLink, requestQuickNote } from "../notes/quick-note"

/**
 * Rewrites links the system opens the app with, before Expo Router routes them. The quick-note
 * app shortcut (R0-6) becomes a request that `QuickNoteOpener` carries out once the session is
 * ready; a cold start shows Today underneath, a warm one stays where it is.
 */
export function redirectSystemPath({ path, initial }: { path: string; initial: boolean }): string | null {
  try {
    if (isQuickNoteLink(path)) {
      requestQuickNote()
      return initial ? "/today" : null
    }
  } catch (e) {
    console.error("Could not read the link", e)
  }
  return path
}
