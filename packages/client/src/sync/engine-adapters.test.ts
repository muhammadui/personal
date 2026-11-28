import { newId } from "@personal/core"
import { afterEach, describe, expect, it, vi } from "vitest"
import { PersonalDb, deleteLocalData } from "../data/db"
import { Store } from "../data/store"
import type { Environment, Timers } from "../platform"
import { SyncEngine, type EngineOptions } from "./engine"
import { FakeSyncServer } from "./fake-server"

const cleanup: (() => Promise<void> | void)[] = []
afterEach(async () => {
  for (const c of cleanup.splice(0)) await c()
})

function setup(opts: EngineOptions) {
  const userId = newId()
  const db = new PersonalDb(userId)
  const store = new Store(db, "dev1")
  const engine = new SyncEngine(store, opts)
  cleanup.push(async () => {
    engine.stop()
    db.close()
    await deleteLocalData(userId)
  })
  return { store, engine }
}

/** An environment whose events the test fires by hand. */
function manualEnvironment(online = true) {
  const handlers = { online: new Set<() => void>(), offline: new Set<() => void>(), foreground: new Set<() => void>(), background: new Set<() => void>() }
  const sub = (set: Set<() => void>) => (fn: () => void) => {
    set.add(fn)
    return () => set.delete(fn)
  }
  const env: Environment = {
    isOnline: () => online,
    onOnline: sub(handlers.online),
    onOffline: sub(handlers.offline),
    onForeground: sub(handlers.foreground),
    onBackground: sub(handlers.background),
  }
  const fire = (name: keyof typeof handlers) => handlers[name].forEach((fn) => fn())
  return { env, handlers, fire }
}

const task = { list_id: null, title: "x", due_has_time: false, priority: "none" as const, status: "open" as const, flagged: false, sort_order: 1 }

describe("SyncEngine network adapter", () => {
  it("prefixes the base URL and sends the auth headers and credentials mode it was given", async () => {
    const server = new FakeSyncServer()
    const calls: { url: string; init: RequestInit | undefined }[] = []
    const fetchSpy: typeof fetch = async (input, init) => {
      calls.push({ url: String(input), init })
      return server.fetch(input, init)
    }
    const { store, engine } = setup({
      fetch: fetchSpy,
      baseUrl: "https://notes.example.com",
      credentials: "omit",
      headers: async () => ({ authorization: "Bearer t0ken" }),
      openSocket: () => null,
    })
    await store.create("tasks", task)
    await engine.syncNow()
    expect(calls.map((c) => new URL(c.url).pathname)).toEqual(["/api/sync/push", "/api/sync/pull"])
    for (const c of calls) {
      expect(c.url.startsWith("https://notes.example.com/api/sync/")).toBe(true)
      expect(c.init?.credentials).toBe("omit")
      expect((c.init?.headers as Record<string, string>).authorization).toBe("Bearer t0ken")
      expect((c.init?.headers as Record<string, string>)["content-type"]).toBe("application/json")
    }
    expect(await store.pendingCount()).toBe(0)
  })

  it("defaults to same-origin cookies and relative URLs", async () => {
    const server = new FakeSyncServer()
    const calls: { url: string; init: RequestInit | undefined }[] = []
    const { engine } = setup({
      fetch: async (input, init) => {
        calls.push({ url: String(input), init })
        return server.fetch(input, init)
      },
      openSocket: () => null,
    })
    await engine.syncNow()
    expect(calls[0]?.url).toBe("/api/sync/pull?since=0&limit=1000")
    expect(calls[0]?.init?.credentials).toBe("same-origin")
  })

  it("opens the WebSocket at the origin derived from an absolute base URL", () => {
    const urls: string[] = []
    const { engine } = setup({
      fetch: new FakeSyncServer().fetch,
      baseUrl: "https://notes.example.com",
      openSocket: (url) => {
        urls.push(url)
        return null
      },
    })
    engine.start()
    expect(urls).toEqual(["wss://notes.example.com/api/ws?deviceId=dev1"])
  })

  it("uses an explicit socket origin, and opens no socket for a same-origin base URL without one", () => {
    const urls: string[] = []
    const openSocket = (url: string) => {
      urls.push(url)
      return null
    }
    setup({ fetch: new FakeSyncServer().fetch, socketOrigin: "ws://localhost:5173", openSocket }).engine.start()
    setup({ fetch: new FakeSyncServer().fetch, openSocket }).engine.start()
    setup({ fetch: new FakeSyncServer().fetch, baseUrl: "https://x.test", socketOrigin: null, openSocket }).engine.start()
    expect(urls).toEqual(["ws://localhost:5173/api/ws?deviceId=dev1"])
  })
})

describe("SyncEngine environment adapter", () => {
  it("takes its first online state from the environment", () => {
    const { engine } = setup({ environment: manualEnvironment(false).env, openSocket: () => null })
    expect(engine.getStatus().online).toBe(false)
  })

  it("syncs on online and foreground, marks offline, and unsubscribes on stop", async () => {
    const server = new FakeSyncServer()
    const { env, handlers, fire } = manualEnvironment()
    const { store, engine } = setup({ fetch: server.fetch, environment: env, openSocket: () => null })
    engine.start()
    await engine.syncNow()

    fire("offline")
    expect(engine.getStatus().online).toBe(false)

    server.offline = true
    await store.create("tasks", task)
    server.offline = false
    const before = server.pushCalls
    fire("online")
    expect(engine.getStatus().online).toBe(true)
    await engine.syncNow()
    expect(server.pushCalls).toBeGreaterThan(before)
    expect(await store.pendingCount()).toBe(0)

    const syncSpy = vi.spyOn(engine, "syncNow")
    fire("foreground")
    expect(syncSpy).toHaveBeenCalled()

    engine.stop()
    expect(handlers.online.size + handlers.offline.size + handlers.foreground.size).toBe(0)
  })

  it("runs its timers through the timers adapter", () => {
    const intervals: number[] = []
    const cleared: unknown[] = []
    const timers: Timers = {
      setTimeout: () => "t",
      clearTimeout: (h) => cleared.push(h),
      setInterval: (_fn, ms) => {
        intervals.push(ms)
        return "poll"
      },
      clearInterval: (h) => cleared.push(h),
    }
    const { engine } = setup({ fetch: new FakeSyncServer().fetch, timers, pollMs: 1234, openSocket: () => null })
    engine.start()
    expect(intervals).toEqual([1234])
    engine.stop()
    expect(cleared).toContain("poll")
  })
})
