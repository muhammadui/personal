/**
 * Stroke keys (docs/plans/notebooks-data-model.md section 4): six base-36 characters of a
 * page-local Lamport sequence, then four random base-36 characters. Sorting keys gives the
 * z-order: a stroke drawn after seeing another gets a higher sequence and sits above it;
 * concurrent strokes tie-break by the random suffix. No wall clock is involved.
 */
export const MAX_STROKE_SEQ = 36 ** 6 - 1
const KEY_RE = /^[0-9a-z]{10}$/

export function isStrokeKey(key: string): boolean {
  return KEY_RE.test(key)
}

/** The Lamport sequence of a key, or -1 when it is not a stroke key. */
export function strokeSeq(key: string): number {
  return isStrokeKey(key) ? parseInt(key.slice(0, 6), 36) : -1
}

/** A key for sequence `seq` (1..36^6-1) with a random suffix. */
export function makeStrokeKey(seq: number, random: () => number = Math.random): string {
  const s = Math.max(0, Math.min(MAX_STROKE_SEQ, Math.floor(seq)))
  let suffix = ""
  for (let i = 0; i < 4; i++) suffix += Math.min(35, Math.floor(random() * 36)).toString(36)
  return s.toString(36).padStart(6, "0") + suffix
}
