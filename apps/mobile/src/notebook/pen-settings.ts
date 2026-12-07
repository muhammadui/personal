import { DEFAULT_PEN, parsePenState, type PenState } from "@personal/client"

/**
 * The phone's pen settings (tool, colours, sizes, sensitivity, the two pen switches): this device
 * only, never synced, as on the web. Stored as JSON in a small key-value store; the shared
 * `parsePenState` checks what comes back.
 */

export type KeyValue = { get: (key: string) => string | null; set: (key: string, value: string) => void }

export const PEN_KEY = "personal.pen"

export type PenSettings = {
  read: () => PenState
  update: (change: Partial<PenState>) => void
  subscribe: (fn: () => void) => () => void
}

export function createPenSettings(kv: KeyValue): PenSettings {
  let current: PenState | null = null
  const listeners = new Set<() => void>()
  const read = (): PenState => {
    if (current) return current
    let stored: unknown
    try {
      stored = JSON.parse(kv.get(PEN_KEY) ?? "{}")
    } catch {
      stored = {}
    }
    current = parsePenState(stored)
    return current
  }
  return {
    read,
    update(change) {
      current = { ...read(), ...change }
      try {
        kv.set(PEN_KEY, JSON.stringify(current))
      } catch (e) {
        // The choice still applies until the app closes.
        console.warn("Could not save the pen settings", e)
      }
      for (const fn of listeners) fn()
    },
    subscribe(fn) {
      listeners.add(fn)
      return () => listeners.delete(fn)
    },
  }
}

export { DEFAULT_PEN }
