import { DEFAULT_PEN, parsePenState, type PenState } from "@personal/client"
import { useCallback, useSyncExternalStore } from "react"

/**
 * Pen settings kept on this device only (localStorage): pressure sensitivity depends on the pen
 * and screen in hand, and the last tool, colours and thicknesses are a convenience. The settings
 * themselves (and how stored values are checked) are shared with the phone in @personal/client.
 */

export { CANVAS_TOOLS, DEFAULT_PEN, SENSITIVITY_OPTIONS, type CanvasTool, type PenState } from "@personal/client"

const KEY = "personal.pen"
const listeners = new Set<() => void>()
let current: PenState | null = null

function read(): PenState {
  if (current) return current
  let stored: unknown = {}
  try {
    stored = JSON.parse(localStorage.getItem(KEY) ?? "{}")
  } catch {
    stored = {}
  }
  current = parsePenState(stored)
  return current
}

export function setPenState(change: Partial<PenState>): void {
  current = { ...read(), ...change }
  try {
    localStorage.setItem(KEY, JSON.stringify(current))
  } catch {
    // Storage can be unavailable (private mode); the choice still applies for this session.
  }
  for (const fn of listeners) fn()
}

function subscribe(fn: () => void): () => void {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

export function usePenState(): [PenState, (change: Partial<PenState>) => void] {
  const state = useSyncExternalStore(subscribe, read, () => DEFAULT_PEN)
  return [state, useCallback((change: Partial<PenState>) => setPenState(change), [])]
}
