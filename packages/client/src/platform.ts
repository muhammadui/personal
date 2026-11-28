import type { DexieOptions } from "dexie"

/**
 * The small set of things the data layer needs from the platform it runs on. The web app passes
 * the browser versions from `@personal/client/browser`; a phone app passes its own.
 */

export type Unsubscribe = () => void

/**
 * Where IndexedDB comes from. Leave both out to use the browser's globals. A phone passes an
 * IndexedDB implementation backed by SQLite; tests use fake-indexeddb.
 */
export type DatabaseAdapter = Pick<DexieOptions, "indexedDB" | "IDBKeyRange">

/** Network state and app lifecycle events. */
export type Environment = {
  /** True when the device thinks it has a connection. */
  isOnline(): boolean
  onOnline(fn: () => void): Unsubscribe
  onOffline(fn: () => void): Unsubscribe
  /** The app came to the foreground, or its window got focus. */
  onForeground(fn: () => void): Unsubscribe
  /** The app went to the background (hidden). */
  onBackground(fn: () => void): Unsubscribe
}

/** An environment with no events that always reports online. The default, and handy in tests. */
export const staticEnvironment: Environment = {
  isOnline: () => true,
  onOnline: () => () => undefined,
  onOffline: () => () => undefined,
  onForeground: () => () => undefined,
  onBackground: () => () => undefined,
}

export type TimerHandle = unknown

export type Timers = {
  setTimeout(fn: () => void, ms: number): TimerHandle
  clearTimeout(handle: TimerHandle): void
  setInterval(fn: () => void, ms: number): TimerHandle
  clearInterval(handle: TimerHandle): void
}

/**
 * The standard timer functions. They are looked up on every call, so test fake timers installed
 * after the engine was created still apply.
 */
export const globalTimers: Timers = {
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
  setInterval: (fn, ms) => setInterval(fn, ms),
  clearInterval: (h) => clearInterval(h as ReturnType<typeof setInterval>),
}
