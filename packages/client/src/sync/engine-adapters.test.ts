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

/**
 * A fetch whose next `hang` calls never answer, like a request on a connection that airplane mode
 * cut without a reset (React Native's Android client has no timeout). Only an abort ends them.
 */
function droppingFetch(server: FakeSyncServer) {
  const state = { hang: 0, hung: 0 }
  const fetchImpl: typeof fetch = (input, init) => {
    if (state.hang > 0) {
      state.hang--
      state.hung++
      return new Promise<Response>((_, reject) => {
        init?.signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")))
      })
    }
    return server.fetch(input, init)
  }
  return { fetch: fetchImpl, state }
}

const settledWithin = (p: Promise<unknown>, ms: number) =>
  Promise.race([p.then(() => true), new Promise<boolean>((r) => setTimeout(() => r(false), ms))])

/** A WebSocket stand-in whose close event arrives later, as in a browser or React Native. */
function fakeSocket() {
  const ws = {
    readyState: 0,
    onopen: null as (() => void) | null,
    onclose: null as (() => void) | null,
    onmessage: null as ((ev: { data: unknown }) => void) | null,
    onerror: null as (() => void) | null,
    closed: false,
    send: () => undefined,
    close() {
      this.closed = true
    },
    open() {
      this.readyState = 1
      this.onopen?.()
    },
    fireClose() {
      this.readyState = 3
      this.onclose?.()
    },
  }
  return ws
}

describe("SyncEngine after the network drops (airplane mode)", () => {
  it("pushes as soon as the network is back when a push was left hanging by the drop", async () => {
    const server = new FakeSyncServer()
    const net = droppingFetch(server)
    const { env, fire } = manualEnvironment()
    const { store, engine } = setup({ fetch: net.fetch, environment: env, openSocket: () => null, debounceMs: 0 })
    engine.start()
    await engine.syncNow()

    // A change is saved and its push goes out just as airplane mode turns on: it never answers.
    net.state.hang = 1
    await store.create("tasks", task)
    const stuck = engine.syncNow()
    await vi.waitFor(() => expect(net.state.hung).toBe(1))
    fire("offline")
    fire("online")

    expect(await settledWithin(engine.syncNow(), 1000)).toBe(true)
    await settledWithin(stuck, 1000)
    expect(await store.pendingCount()).toBe(0)
    expect(server.pushCalls).toBe(1)
  })

  it("gives up on a request that never answers and retries, even with no network events", async () => {
    const server = new FakeSyncServer()
    const net = droppingFetch(server)
    const { store, engine } = setup({ fetch: net.fetch, openSocket: () => null, requestTimeoutMs: 50, backoffBaseMs: 10, random: () => 1 })
    engine.start()
    await engine.syncNow()

    net.state.hang = 1
    await store.create("tasks", task)
    await engine.syncNow()
    expect(net.state.hung).toBe(1)
    await vi.waitFor(async () => expect(await store.pendingCount()).toBe(0), { timeout: 1000 })
    expect(server.pushCalls).toBe(1)
  })

  it("drops the WebSocket when the network goes and opens a fresh one when it is back", () => {
    const sockets: ReturnType<typeof fakeSocket>[] = []
    const { env, fire } = manualEnvironment()
    const { engine } = setup({
      fetch: new FakeSyncServer().fetch,
      environment: env,
      socketOrigin: "ws://x.test",
      openSocket: () => {
        const ws = fakeSocket()
        sockets.push(ws)
        return ws as unknown as WebSocket
      },
    })
    engine.start()
    sockets[0]?.open()
    expect(engine.getStatus().connected).toBe(true)

    // A socket cut by airplane mode may never report its close; going offline closes it.
    fire("offline")
    expect(sockets[0]?.closed).toBe(true)
    expect(engine.getStatus().connected).toBe(false)

    fire("online")
    expect(sockets).toHaveLength(2)
    sockets[1]?.open()
    // The old socket's late close event must not knock out the new one.
    sockets[0]?.fireClose()
    expect(engine.getStatus().connected).toBe(true)
    expect(sockets).toHaveLength(2)
  })
})
