/** App-wide UI requests between parts of the shell that are not parent and child. */
export type UiEvent =
  // Stable contract: the desktop shell dispatches { type: "quick-add" } for its global shortcut
  // and tray item (apps/desktop/src-tauri/src/site.rs, QUICK_ADD_SCRIPT). Do not rename.
  | { type: "quick-add"; kind?: "task" | "note" | "reminder" }
  // Stable contract: the desktop shell dispatches { type: "new-note" } for its quick-note shortcut
  // and tray item (apps/desktop/src-tauri/src/site.rs, NEW_NOTE_SCRIPT). Do not rename.
  | { type: "new-note" }
  | { type: "session-expired" }
  | { type: "verify-email" }
  | { type: "notify-prompt"; title: string; fireAt: string }

const NAME = "personal:ui"

export function emitUi(event: UiEvent): void {
  window.dispatchEvent(new CustomEvent<UiEvent>(NAME, { detail: event }))
}

export function onUi(fn: (event: UiEvent) => void): () => void {
  const handler = (e: Event) => fn((e as CustomEvent<UiEvent>).detail)
  window.addEventListener(NAME, handler)
  return () => window.removeEventListener(NAME, handler)
}
