/**
 * iCalendar (RFC 5545) text helpers for the calendar feed: escaping, line folding and date
 * formats. String building only, so the feed stays cheap on the Worker's 10 ms CPU budget.
 */

// eslint-disable-next-line no-control-regex
const NEEDS_ESCAPE = /[\\;,\r\n\u0000-\u0008\u000B-\u001F\u007F]/
// eslint-disable-next-line no-control-regex
const ASCII = /^[\x00-\x7f]*$/
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u0008\u000B-\u001F\u007F]/g

/** TEXT value escaping (RFC 5545 3.3.11). Control characters other than tab are dropped. */
export function escapeText(value: string): string {
  if (!NEEDS_ESCAPE.test(value)) return value
  return value
    .replace(/\r\n|\r|\n/g, "\n")
    .replace(/[\\;,\n]/g, (c) => (c === "\n" ? "\\n" : `\\${c}`))
    .replace(CONTROL, "")
}

const utf8Length = (cp: number): number => (cp < 0x80 ? 1 : cp < 0x800 ? 2 : cp < 0x10000 ? 3 : 4)

/**
 * Fold a content line so no line is longer than 75 octets (RFC 5545 3.1). Continuation lines
 * start with one space, which counts towards their 75. A UTF-8 character is never split.
 */
export function foldLine(line: string): string {
  // Fast paths: 25 UTF-16 units are at most 75 UTF-8 octets; ASCII is one octet per unit.
  if (line.length <= 25) return line
  if (ASCII.test(line)) {
    if (line.length <= 75) return line
    let out = line.slice(0, 75)
    for (let i = 75; i < line.length; i += 74) out += "\r\n " + line.slice(i, i + 74)
    return out
  }
  let out = ""
  let current = ""
  let octets = 0
  for (const ch of line) {
    const n = utf8Length(ch.codePointAt(0)!)
    if (octets + n > 75) {
      out += current + "\r\n "
      current = ""
      octets = 1
    }
    current += ch
    octets += n
  }
  return out + current
}

/** Join content lines into a calendar body: folded, CRLF line endings, trailing CRLF. */
export function joinLines(lines: string[]): string {
  let out = ""
  for (const l of lines) out += foldLine(l) + "\r\n"
  return out
}

const pad = (n: number, w = 2): string => String(n).padStart(w, "0")

/** 2026-11-28T09:00:00.000Z → 20261128T090000Z */
export function formatUtc(ms: number): string {
  const s = new Date(ms).toISOString()
  return s.slice(0, 4) + s.slice(5, 7) + s.slice(8, 13) + s.slice(14, 16) + s.slice(17, 19) + "Z"
}

/** Wall-clock date-time without a zone (used with TZID): 20261128T090000 */
export function formatLocal(l: { year: number; month: number; day: number; hour: number; minute: number }): string {
  return `${pad(l.year, 4)}${pad(l.month)}${pad(l.day)}T${pad(l.hour)}${pad(l.minute)}00`
}

/** DATE value: 20261128 */
export function formatDate(l: { year: number; month: number; day: number }): string {
  return `${pad(l.year, 4)}${pad(l.month)}${pad(l.day)}`
}

/** UTC offset in minutes → +0100 / -0430 */
export function formatOffset(minutes: number): string {
  const sign = minutes < 0 ? "-" : "+"
  const m = Math.abs(minutes)
  return `${sign}${pad(Math.floor(m / 60))}${pad(m % 60)}`
}
