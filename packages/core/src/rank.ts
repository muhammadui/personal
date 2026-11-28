/**
 * String fractional index for ordering notebook pages (docs/plans/notebooks-data-model.md 3.2).
 * A rank is a base-62 fraction written with the digits 0-9A-Za-z (ASCII order = digit order), so
 * plain string comparison orders ranks. No floats, so no precision loss; no dependency.
 * Two devices can create the same rank concurrently: sort by (rank, id).
 */
export const RANK_DIGITS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz"
export const MAX_RANK_LENGTH = 64
const BASE = RANK_DIGITS.length
const RANK_RE = /^[0-9A-Za-z]{1,64}$/

export function isRank(s: unknown): s is string {
  return typeof s === "string" && RANK_RE.test(s)
}

const digit = (c: string | undefined) => (c === undefined ? 0 : RANK_DIGITS.indexOf(c))

/** Trailing zeros do not change a fraction's value; strip them before comparing gaps. */
const normal = (s: string) => s.replace(/0+$/, "")

/** a < mid < b, for normalised a ("" = 0) and b (null = 1). Classic midpoint of digit strings. */
function midpoint(a: string, b: string | null): string {
  if (b !== null) {
    let n = 0
    while ((a[n] ?? "0") === b[n]) n++
    if (n > 0) return b.slice(0, n) + midpoint(a.slice(n), b.slice(n))
  }
  const da = digit(a[0])
  const db = b !== null ? digit(b[0]) : BASE
  if (db - da > 1) return RANK_DIGITS[Math.round((da + db) / 2)] as string
  if (b !== null && b.length > 1) return b.slice(0, 1)
  return (RANK_DIGITS[da] as string) + midpoint(a.slice(1), null)
}

/**
 * A rank strictly between `a` and `b` (null = open end). Returns null when there is no room
 * (equal ranks, a ≥ b, or the result would pass 64 characters): the caller then re-spaces the
 * whole list with `spreadRanks`.
 */
export function rankBetween(a: string | null, b: string | null): string | null {
  if ((a !== null && !isRank(a)) || (b !== null && !isRank(b))) return null
  const na = a === null ? "" : normal(a)
  const nb = b === null ? null : normal(b)
  if (nb !== null && (nb === "" || na >= nb)) return null
  const mid = midpoint(na, nb)
  if (mid.length > MAX_RANK_LENGTH) return null
  // Guard the contract against raw inputs with trailing zeros ("1" vs "10" are equal values).
  if ((a !== null && !(a < mid)) || (b !== null && !(mid < b))) return null
  return mid
}

/** `count` evenly spaced short ranks, ascending, for a fresh or re-spaced list. */
export function spreadRanks(count: number): string[] {
  if (count <= 0) return []
  let width = 1
  while (BASE ** width - 1 < count) width++
  const total = BASE ** width
  const out: string[] = []
  for (let i = 1; i <= count; i++) {
    let v = Math.floor((i * total) / (count + 1))
    let s = ""
    for (let k = 0; k < width; k++) {
      s = (RANK_DIGITS[v % BASE] as string) + s
      v = Math.floor(v / BASE)
    }
    out.push(normal(s) || "1")
  }
  return out
}

/** Sort order for ranked rows: by rank, then by id (concurrent equal ranks). */
export function compareRanked(a: { rank: string; id: string }, b: { rank: string; id: string }): number {
  if (a.rank !== b.rank) return a.rank < b.rank ? -1 : 1
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0
}
