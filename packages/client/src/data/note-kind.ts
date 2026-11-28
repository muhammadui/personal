/**
 * Notes have no `kind` field yet; a newer build may add one (e.g. "notebook"). This build can
 * only open text notes, so anything else is shown read-only with a prompt to update. Checked on
 * the raw record, so it works before the field exists in the schema.
 */
export function isOpenableNote(note: object): boolean {
  const kind = (note as { kind?: unknown }).kind
  return kind === undefined || kind === null || kind === "text"
}
