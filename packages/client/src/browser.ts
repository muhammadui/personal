import type { DatabaseAdapter, Environment } from "./platform"

/**
 * Browser implementations of the platform adapters, for the web app. This is the only file in
 * packages/client allowed to touch window, document, navigator or location (see eslint.config.js).
 */

/** The browser's own IndexedDB: Dexie's defaults. */
export const browserDatabase: DatabaseAdapter = {}

function listen(target: EventTarget, type: string, fn: () => void): () => void {
  target.addEventListener(type, fn)
  return () => target.removeEventListener(type, fn)
}

export const browserEnvironment: Environment = {
  isOnline: () => (typeof navigator === "undefined" ? true : navigator.onLine),
  onOnline: (fn) => (typeof window === "undefined" ? () => undefined : listen(window, "online", fn)),
  onOffline: (fn) => (typeof window === "undefined" ? () => undefined : listen(window, "offline", fn)),
  onForeground: (fn) => {
    if (typeof window === "undefined") return () => undefined
    const visible = () => {
      if (document.visibilityState === "visible") fn()
    }
    const offFocus = listen(window, "focus", fn)
    const offVisible = listen(document, "visibilitychange", visible)
    return () => {
      offFocus()
      offVisible()
    }
  },
  onBackground: (fn) => {
    if (typeof document === "undefined") return () => undefined
    return listen(document, "visibilitychange", () => {
      if (document.visibilityState === "hidden") fn()
    })
  },
}

/** WebSocket origin of the page ("wss://host" on https), for the engine's `socketOrigin`. */
export function browserSocketOrigin(): string | null {
  if (typeof location === "undefined") return null
  return `${location.protocol === "https:" ? "wss:" : "ws:"}//${location.host}`
}
