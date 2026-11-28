import type { Environment, Unsubscribe } from "@personal/client"

/** The parts of React Native's AppState the environment needs. */
export type AppStateLike = {
  currentState: string | null | undefined
  addEventListener(type: "change", fn: (state: string) => void): { remove(): void }
}

export type NetworkStateLike = { isConnected?: boolean | null; isInternetReachable?: boolean | null }

/** The parts of expo-network the environment needs. */
export type NetworkLike = {
  getNetworkStateAsync(): Promise<NetworkStateLike>
  addNetworkStateListener(fn: (state: NetworkStateLike) => void): { remove(): void }
}

/** Offline only when the phone says so; "unknown" (null) counts as online so sync keeps trying. */
export function isOnlineState(state: NetworkStateLike): boolean {
  return state.isConnected !== false && state.isInternetReachable !== false
}

/**
 * The shared code's Environment on a phone: online/offline from expo-network, foreground and
 * background from AppState. One listener of each kind is kept for the app's lifetime.
 */
export function createPhoneEnvironment(appState: AppStateLike, network: NetworkLike): Environment {
  let online = true
  const listeners = {
    online: new Set<() => void>(),
    offline: new Set<() => void>(),
    foreground: new Set<() => void>(),
    background: new Set<() => void>(),
  }
  const emit = (set: Set<() => void>) => {
    for (const fn of [...set]) fn()
  }
  const setOnline = (next: boolean) => {
    if (next === online) return
    online = next
    emit(next ? listeners.online : listeners.offline)
  }

  network
    .getNetworkStateAsync()
    .then((s) => setOnline(isOnlineState(s)))
    .catch((e: unknown) => console.warn("Could not read the network state", e))
  network.addNetworkStateListener((s) => setOnline(isOnlineState(s)))

  let active = appState.currentState == null || appState.currentState === "active"
  appState.addEventListener("change", (state) => {
    // "inactive" (iOS app switcher, a system sheet) is neither; only active <-> background counts.
    if (state === "active" && !active) {
      active = true
      emit(listeners.foreground)
    } else if (state === "background" && active) {
      active = false
      emit(listeners.background)
    }
  })

  const on =
    (set: Set<() => void>) =>
    (fn: () => void): Unsubscribe => {
      set.add(fn)
      return () => set.delete(fn)
    }

  return {
    isOnline: () => online,
    onOnline: on(listeners.online),
    onOffline: on(listeners.offline),
    onForeground: on(listeners.foreground),
    onBackground: on(listeners.background),
  }
}
