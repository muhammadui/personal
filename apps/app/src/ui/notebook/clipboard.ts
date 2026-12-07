import type { Clip } from "@personal/client"

/**
 * The notebook clipboard (lasso Copy / Paste): kept in memory on this device only, so a copy can
 * be pasted onto another page or notebook. Nothing is written to the page until it is pasted.
 */
let clip: { data: Clip; pageId: string } | null = null
const listeners = new Set<() => void>()

export function setClipboard(data: Clip, pageId: string): void {
  clip = { data, pageId }
  for (const fn of listeners) fn()
}

export function getClipboard(): { data: Clip; pageId: string } | null {
  return clip
}

export function onClipboard(fn: () => void): () => void {
  listeners.add(fn)
  return () => listeners.delete(fn)
}
