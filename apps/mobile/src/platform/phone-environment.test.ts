import { describe, expect, it, vi } from "vitest"
import { createPhoneEnvironment, isOnlineState, type AppStateLike, type NetworkLike, type NetworkStateLike } from "./phone-environment"

function fakes(initial: NetworkStateLike = { isConnected: true, isInternetReachable: true }) {
  let appListener: (s: string) => void = () => undefined
  let netListener: (s: NetworkStateLike) => void = () => undefined
  const appState: AppStateLike = {
    currentState: "active",
    addEventListener: (_type, fn) => {
      appListener = fn
      return { remove: () => undefined }
    },
  }
  const network: NetworkLike = {
    getNetworkStateAsync: () => Promise.resolve(initial),
    addNetworkStateListener: (fn) => {
      netListener = fn
      return { remove: () => undefined }
    },
  }
  return { appState, network, app: (s: string) => appListener(s), net: (s: NetworkStateLike) => netListener(s) }
}

describe("phone environment", () => {
  it("treats unknown reachability as online and a definite no as offline", () => {
    expect(isOnlineState({ isConnected: true, isInternetReachable: null })).toBe(true)
    expect(isOnlineState({})).toBe(true)
    expect(isOnlineState({ isConnected: false })).toBe(false)
    expect(isOnlineState({ isConnected: true, isInternetReachable: false })).toBe(false)
  })

  it("reports going offline and back online once each", async () => {
    const f = fakes()
    const env = createPhoneEnvironment(f.appState, f.network)
    await Promise.resolve()
    const onOnline = vi.fn()
    const onOffline = vi.fn()
    env.onOnline(onOnline)
    env.onOffline(onOffline)
    f.net({ isConnected: false })
    f.net({ isConnected: false })
    expect(env.isOnline()).toBe(false)
    f.net({ isConnected: true, isInternetReachable: true })
    expect(env.isOnline()).toBe(true)
    expect(onOffline).toHaveBeenCalledTimes(1)
    expect(onOnline).toHaveBeenCalledTimes(1)
  })

  it("starts offline when the first network read says so", async () => {
    const f = fakes({ isConnected: false })
    const env = createPhoneEnvironment(f.appState, f.network)
    await new Promise((r) => setTimeout(r, 0))
    expect(env.isOnline()).toBe(false)
  })

  it("maps AppState to foreground and background, ignoring inactive", () => {
    const f = fakes()
    const env = createPhoneEnvironment(f.appState, f.network)
    const fg = vi.fn()
    const bg = vi.fn()
    const stop = env.onForeground(fg)
    env.onBackground(bg)
    f.app("inactive")
    f.app("background")
    f.app("background")
    f.app("active")
    expect(bg).toHaveBeenCalledTimes(1)
    expect(fg).toHaveBeenCalledTimes(1)
    stop()
    f.app("background")
    f.app("active")
    expect(fg).toHaveBeenCalledTimes(1)
  })
})
