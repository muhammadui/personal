import type * as Browser from "@personal/client/browser"
import { FakeSyncServer } from "@personal/client/testing"
import { act, render, waitFor } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { SessionProvider, useSessionContext } from "./session"

const user = { id: "0190a000-0000-7000-8000-000000000001", email: "a@example.com", name: "A", emailVerified: true }

vi.mock("../lib/auth-client", () => ({
  authClient: { signOut: () => Promise.resolve() },
  currentUser: () => Promise.resolve(user),
}))
// No WebSocket in the test: the engine falls back to polling.
vi.mock("@personal/client/browser", async (importOriginal) => {
  const real = await importOriginal<typeof Browser>()
  return { ...real, browserSocketOrigin: () => null }
})

type Ctx = ReturnType<typeof useSessionContext>

function Probe({ onCtx }: { onCtx: (c: Ctx) => void }) {
  onCtx(useSessionContext())
  return null
}

afterEach(() => {
  vi.unstubAllGlobals()
  localStorage.clear()
})

describe("SessionProvider", () => {
  it("signing in again as the same user resumes sync and clears the notice without a reload", async () => {
    const server = new FakeSyncServer()
    vi.stubGlobal("fetch", server.fetch)
    let ctx: Ctx | null = null
    const view = render(
      <SessionProvider>
        <Probe onCtx={(c) => (ctx = c)} />
      </SessionProvider>,
    )
    await waitFor(() => expect(ctx?.state.status).toBe("ready"))
    const session = ctx!.state.status === "ready" ? ctx!.state.session : null
    if (!session) throw new Error("no session")
    const { engine, store } = session

    // The session expires on the server; a local write queues and sync pauses.
    server.unauthorized = true
    const id = await store.create("tasks", {
      list_id: null,
      title: "while expired",
      due_has_time: false,
      priority: "none",
      status: "open",
      flagged: false,
      sort_order: 1,
    })
    await engine.syncNow()
    expect(engine.getStatus().needsSignIn).toBe(true)
    expect(await store.pendingCount()).toBeGreaterThan(0)

    // The user signs in again with the same account (sign-in dialog calls startSession).
    server.unauthorized = false
    await act(() => ctx!.startSession(user))
    await waitFor(() => expect(engine.getStatus().needsSignIn).toBe(false))
    await waitFor(async () => expect(await store.pendingCount()).toBe(0))
    expect(engine.getStatus().lastError).toBeNull()
    expect(server.records.get(`tasks:${id}`)?.state.data.title).toBe("while expired")
    // Same session object: no new store, no reload.
    expect(ctx!.state.status === "ready" && ctx!.state.session.engine).toBe(engine)

    await act(() => ctx!.signOut())
    view.unmount()
  })
})
