import { PEN_COLOURS, HIGHLIGHTER_COLOURS, type EraserMode, type InkTool, type Sensitivity, type Thickness } from "@personal/client"
import type { InkColourToken } from "@personal/core"
import { useCallback, useSyncExternalStore } from "react"

/**
 * Pen settings kept on this device only (localStorage): pressure sensitivity depends on the pen
 * and screen in hand, and the last tool, colours and thicknesses are a convenience. Nothing here
 * changes stored ink after it is drawn.
 */

export type PenState = {
  tool: InkTool
  penColour: InkColourToken
  highlighterColour: InkColourToken
  penThickness: Thickness
  highlighterThickness: Thickness
  eraserThickness: Thickness
  eraserMode: EraserMode
  sensitivity: Sensitivity
}

export const DEFAULT_PEN: PenState = {
  tool: "pen",
  penColour: PEN_COLOURS[0]!.token,
  highlighterColour: HIGHLIGHTER_COLOURS[0]!.token,
  penThickness: 2,
  highlighterThickness: 2,
  eraserThickness: 2,
  eraserMode: "partial",
  sensitivity: "medium",
}

const KEY = "personal.pen"
const listeners = new Set<() => void>()
let current: PenState | null = null

function read(): PenState {
  if (current) return current
  let stored: Partial<PenState> = {}
  try {
    stored = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<PenState>
  } catch {
    stored = {}
  }
  const pick = <K extends keyof PenState>(k: K, ok: (v: unknown) => boolean): PenState[K] => (ok(stored[k]) ? (stored[k] as PenState[K]) : DEFAULT_PEN[k])
  const thick = (v: unknown) => v === 1 || v === 2 || v === 3
  current = {
    tool: pick("tool", (v) => v === "pen" || v === "highlighter" || v === "eraser"),
    penColour: pick("penColour", (v) => PEN_COLOURS.some((c) => c.token === v)),
    highlighterColour: pick("highlighterColour", (v) => HIGHLIGHTER_COLOURS.some((c) => c.token === v)),
    penThickness: pick("penThickness", thick),
    highlighterThickness: pick("highlighterThickness", thick),
    eraserThickness: pick("eraserThickness", thick),
    eraserMode: pick("eraserMode", (v) => v === "partial" || v === "stroke"),
    sensitivity: pick("sensitivity", (v) => v === "low" || v === "medium" || v === "high"),
  }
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

export const SENSITIVITY_OPTIONS: { value: Sensitivity; label: string }[] = [
  { value: "low", label: "Low" },
  { value: "medium", label: "Medium" },
  { value: "high", label: "High" },
]
