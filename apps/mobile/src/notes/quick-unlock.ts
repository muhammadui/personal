import type { Stored } from "@personal/client"

/**
 * The hook for Face ID / fingerprint unlock (N-B7). The locked-note screen asks the registered
 * method first; with none registered (today) it shows only the PIN pad. N-B7 registers one that
 * keeps the PIN in the phone's secure storage behind biometrics: `remember` is called after each
 * successful PIN unlock, and `unlock` returns the PIN (or null when the person cancels), which the
 * screen then checks with the shared `unlockNote` like a typed PIN.
 */
export type QuickUnlock = {
  /** Button label, e.g. "Use Face ID". */
  label: string
  /** True when this note can be opened this way on this phone. */
  available: (note: Stored<"notes">) => Promise<boolean>
  unlock: (note: Stored<"notes">) => Promise<string | null>
  remember: (note: Stored<"notes">, pin: string) => Promise<void>
}

let current: QuickUnlock | null = null

export function setQuickUnlock(method: QuickUnlock | null): void {
  current = method
}

export function quickUnlock(): QuickUnlock | null {
  return current
}
