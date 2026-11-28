// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest"
import { browserEnvironment, browserSocketOrigin } from "./browser"

function setVisibility(state: DocumentVisibilityState) {
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => state })
  document.dispatchEvent(new Event("visibilitychange"))
}

afterEach(() => {
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "visible" })
})

describe("browser environment adapter", () => {
  it("reports navigator.onLine", () => {
    const spy = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false)
    expect(browserEnvironment.isOnline()).toBe(false)
    spy.mockReturnValue(true)
    expect(browserEnvironment.isOnline()).toBe(true)
    spy.mockRestore()
  })

  it("passes on online and offline events until unsubscribed", () => {
    const on = vi.fn()
    const off = vi.fn()
    const stopOn = browserEnvironment.onOnline(on)
    const stopOff = browserEnvironment.onOffline(off)
    window.dispatchEvent(new Event("online"))
    window.dispatchEvent(new Event("offline"))
    expect(on).toHaveBeenCalledTimes(1)
    expect(off).toHaveBeenCalledTimes(1)
    stopOn()
    stopOff()
    window.dispatchEvent(new Event("online"))
    window.dispatchEvent(new Event("offline"))
    expect(on).toHaveBeenCalledTimes(1)
    expect(off).toHaveBeenCalledTimes(1)
  })

  it("treats window focus and becoming visible as foreground, hidden as background", () => {
    const fg = vi.fn()
    const bg = vi.fn()
    const stopFg = browserEnvironment.onForeground(fg)
    const stopBg = browserEnvironment.onBackground(bg)
    window.dispatchEvent(new Event("focus"))
    setVisibility("hidden")
    setVisibility("visible")
    expect(fg).toHaveBeenCalledTimes(2)
    expect(bg).toHaveBeenCalledTimes(1)
    stopFg()
    stopBg()
    window.dispatchEvent(new Event("focus"))
    setVisibility("hidden")
    expect(fg).toHaveBeenCalledTimes(2)
    expect(bg).toHaveBeenCalledTimes(1)
  })

  it("derives the WebSocket origin from the page", () => {
    expect(browserSocketOrigin()).toBe(`ws://${location.host}`)
  })
})
