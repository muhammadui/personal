/**
 * Note kinds each app can open. A newer build may sync a kind an older one does not know; that
 * note is shown read-only with a prompt to update. The web app and the phone app both open
 * notebooks and whiteboards (R1-2..R1-8); the default stays text only, for older callers.
 */
export const TEXT_NOTE_KINDS: readonly string[] = ["text"]
export const WEB_NOTE_KINDS: readonly string[] = ["text", "notebook", "whiteboard"]
export const PHONE_NOTE_KINDS: readonly string[] = ["text", "notebook", "whiteboard"]

/** Checked on the raw record, so it works before the field exists in the schema. Absent or null kind = text. */
export function isOpenableNote(note: object, kinds: readonly string[] = TEXT_NOTE_KINDS): boolean {
  const kind = (note as { kind?: unknown }).kind
  if (kind === undefined || kind === null) return true
  return typeof kind === "string" && kinds.includes(kind)
}
