import type { StrokeV1 } from "@personal/core"
import * as Y from "yjs"

/** Test helpers for ink. Not for app code. */

/** A small pen stroke whose points start at (x, y). */
export function penStroke(x: number, y: number, n = 6): StrokeV1 {
  return {
    tool: "pen",
    colour: 0,
    width: 40,
    opacity: 255,
    renderVersion: 1,
    t0: 1000,
    durationMs: 50,
    pressure: true,
    time: false,
    points: Array.from({ length: n }, (_, i) => ({ x: x + i * 13, y: y + ((i * 7) % 5), p: 0.5 })),
  }
}

/** Does `haystack` contain the byte run `needle`? */
export function containsBytes(haystack: Uint8Array, needle: Uint8Array): boolean {
  outer: for (let i = 0; i + needle.length <= haystack.length; i++) {
    for (let j = 0; j < needle.length; j++) if (haystack[i + j] !== needle[j]) continue outer
    return true
  }
  return false
}

/** Exchange full state between two docs (both directions). */
export function syncDocs(a: Y.Doc, b: Y.Doc): void {
  Y.applyUpdate(b, Y.encodeStateAsUpdate(a, Y.encodeStateVector(b)), "remote")
  Y.applyUpdate(a, Y.encodeStateAsUpdate(b, Y.encodeStateVector(a)), "remote")
}
