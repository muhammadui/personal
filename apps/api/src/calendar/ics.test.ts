import { describe, expect, it } from "vitest"
import { escapeText, foldLine, formatDate, formatLocal, formatOffset, formatUtc, joinLines } from "./ics"

const octets = (s: string) => new TextEncoder().encode(s).length

describe("escapeText", () => {
  it("escapes backslash, semicolon, comma and newlines (RFC 5545 3.3.11)", () => {
    expect(escapeText("a\\b;c,d")).toBe("a\\\\b\\;c\\,d")
    expect(escapeText("line 1\nline 2\r\nline 3\rline 4")).toBe("line 1\\nline 2\\nline 3\\nline 4")
  })

  it("leaves colons and quotes alone and drops control characters", () => {
    expect(escapeText('Call: "Ada"')).toBe('Call: "Ada"')
    expect(escapeText("a\u0000b\u0007c\td")).toBe("abc\td")
  })
})

describe("foldLine", () => {
  it("does not touch lines of 75 octets or fewer", () => {
    const line = "SUMMARY:" + "x".repeat(67)
    expect(octets(line)).toBe(75)
    expect(foldLine(line)).toBe(line)
  })

  it("folds long ASCII lines at 75 octets with a leading space on continuations", () => {
    const line = "SUMMARY:" + "abcdefghij".repeat(20)
    const folded = foldLine(line)
    const parts = folded.split("\r\n")
    expect(parts.length).toBeGreaterThan(2)
    for (const p of parts) expect(octets(p)).toBeLessThanOrEqual(75)
    expect(parts[0]).toHaveLength(75)
    for (const p of parts.slice(1)) expect(p.startsWith(" ")).toBe(true)
    // Unfolding (remove CRLF + one space) gives the original back.
    expect(folded.replace(/\r\n /g, "")).toBe(line)
  })

  it("never splits a multi-byte UTF-8 character", () => {
    const line = "SUMMARY:" + "Café ".repeat(10) + "日本語".repeat(20) + "🙂".repeat(10)
    const folded = foldLine(line)
    const parts = folded.split("\r\n")
    for (const p of parts) {
      expect(octets(p)).toBeLessThanOrEqual(75)
      // A broken surrogate pair or split byte sequence would not round-trip through UTF-8.
      expect(new TextDecoder("utf-8", { fatal: true, ignoreBOM: false }).decode(new TextEncoder().encode(p))).toBe(p)
      expect(p).not.toMatch(/[\uD800-\uDBFF]$/)
    }
    expect(folded.replace(/\r\n /g, "")).toBe(line)
  })
})

describe("joinLines", () => {
  it("ends every line with CRLF", () => {
    expect(joinLines(["BEGIN:VCALENDAR", "END:VCALENDAR"])).toBe("BEGIN:VCALENDAR\r\nEND:VCALENDAR\r\n")
  })
})

describe("date formats", () => {
  it("formats UTC, local and date values", () => {
    expect(formatUtc(Date.parse("2026-03-05T07:08:09.123Z"))).toBe("20260305T070809Z")
    expect(formatLocal({ year: 2026, month: 12, day: 1, hour: 9, minute: 5 })).toBe("20261201T090500")
    expect(formatDate({ year: 2026, month: 1, day: 2 })).toBe("20260102")
  })

  it("formats UTC offsets", () => {
    expect(formatOffset(60)).toBe("+0100")
    expect(formatOffset(0)).toBe("+0000")
    expect(formatOffset(-270)).toBe("-0430")
    expect(formatOffset(345)).toBe("+0545")
  })
})
