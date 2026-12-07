/**
 * Quick note (R0-6) on the phone. The app shortcut on the home-screen icon (Android: long-press;
 * `plugins/with-app-shortcuts.js`) opens `personal://new-note`. Expo Router hands that link to
 * `app/+native-intent.tsx`, which records the request here; `QuickNoteOpener` makes the note once
 * the session is ready, so a cold start that is still signing in or opening storage loses nothing.
 */

export const QUICK_NOTE_LINK = "personal://new-note"

type Listener = () => void
let pending = false
const listeners = new Set<Listener>()

/** True for the quick-note link, as Expo Router passes it (full URL or bare path). */
export function isQuickNoteLink(path: string): boolean {
  const bare = path
    .replace(/^personal:\/\//i, "")
    .replace(/^\/+/, "")
    .replace(/[?#].*$/, "")
    .replace(/\/+$/, "")
  return bare.toLowerCase() === "new-note"
}

export function requestQuickNote(): void {
  pending = true
  for (const fn of listeners) fn()
}

/** Takes a waiting request (once). */
export function takeQuickNote(): boolean {
  const was = pending
  pending = false
  return was
}

export function onQuickNote(fn: Listener): () => void {
  listeners.add(fn)
  return () => listeners.delete(fn)
}
