import type { PenState } from "@personal/client"
import Storage from "expo-sqlite/kv-store"
import { useCallback, useSyncExternalStore } from "react"
import { createPenSettings } from "./pen-settings"

/** The pen settings, kept in expo-sqlite's key-value store (synchronous, device only). */
const settings = createPenSettings({ get: (k) => Storage.getItemSync(k), set: (k, v) => Storage.setItemSync(k, v) })

export function usePenState(): [PenState, (change: Partial<PenState>) => void] {
  const state = useSyncExternalStore(settings.subscribe, settings.read, settings.read)
  return [state, useCallback((change: Partial<PenState>) => settings.update(change), [])]
}
