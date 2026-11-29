import { deleteLocalData, forgetUnlockedKeysWhenHidden, openUserStore, startMaintenance, SyncEngine, type Store, type SyncStatus } from "@personal/client"
import * as Network from "expo-network"
import * as SecureStore from "expo-secure-store"
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react"
import { AppState } from "react-native"
import { authClient, currentUser, sessionCookie, signOutOfServer, type AuthUser } from "../auth/auth-client"
import { API_URL } from "../config/config"
import { createPhoneEnvironment } from "../platform/phone-environment"
import { unregisterNativePush } from "../push/unregister-native-push"
import { wipeDeletedSqlite } from "../storage/expo-sqlite"
import { phoneDatabase } from "../storage/phone-database"
import { runStorageSelfTest } from "../storage/self-test"
import { phoneEngineOptions } from "../sync/phone-engine-options"

/** React Native's WebSocket constructor, which also takes headers. */
type NativeWebSocket = new (url: string, protocols: string | string[] | undefined, options: { headers: Record<string, string> }) => WebSocket

export const LAST_USER_KEY = "personal.user"
/** Saved by native push registration (N-B5). */
export const PUSH_TOKEN_KEY = "personal.pushToken"

export type Session = { user: AuthUser; store: Store; engine: SyncEngine; stopMaintenance: () => void }
type State =
  | { status: "checking" }
  | { status: "unsafe" }
  | { status: "signed-out" }
  | { status: "ready"; session: Session; justSignedUp: boolean }

type Ctx = {
  state: State
  startSession: (user: AuthUser, opts?: { justSignedUp?: boolean }) => Promise<void>
  signOut: () => Promise<void>
  refreshUser: () => Promise<void>
}

const SessionContext = createContext<Ctx | null>(null)

/** One environment for the app's lifetime: online/offline and foreground/background. */
const environment = createPhoneEnvironment(AppState, Network)
// Keys of unlocked notes are forgotten when the app goes to the background, as on the web.
forgetUnlockedKeysWhenHidden(environment)

async function readLastUser(): Promise<AuthUser | null> {
  try {
    const raw = await SecureStore.getItemAsync(LAST_USER_KEY)
    return raw ? (JSON.parse(raw) as AuthUser) : null
  } catch (e) {
    console.warn("Could not read the last user", e)
    return null
  }
}

async function saveLastUser(user: AuthUser | null): Promise<void> {
  try {
    if (user) await SecureStore.setItemAsync(LAST_USER_KEY, JSON.stringify(user))
    else await SecureStore.deleteItemAsync(LAST_USER_KEY)
  } catch (e) {
    console.warn("Could not save the last user", e)
  }
}

async function openSession(user: AuthUser): Promise<Session> {
  const store = await openUserStore(user.id, phoneDatabase())
  const { options, prime } = phoneEngineOptions({
    baseUrl: API_URL,
    cookie: sessionCookie,
    environment,
    // React Native's WebSocket takes headers as a third argument; the server needs the cookie.
    openSocket: (url, headers) => new (WebSocket as unknown as NativeWebSocket)(url, undefined, { headers }),
  })
  await prime()
  const engine = new SyncEngine(store, options)
  engine.start()
  await saveLastUser(user)
  const stopMaintenance = startMaintenance(store, engine, environment)
  return { user, store, engine, stopMaintenance }
}

/**
 * Offline-first session, like the web app (docs/auth.md "Offline behaviour"): a phone that has
 * signed in before opens its local data straight away and checks the server session in the
 * background. Before any of that, the storage self-test must pass, or nothing is written.
 */
export function SessionProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<State>({ status: "checking" })
  const current = useRef<Session | null>(null)

  const startSession = useCallback(async (user: AuthUser, opts?: { justSignedUp?: boolean }) => {
    const previous = current.current
    if (previous?.user.id === user.id && !previous.engine.getStatus().needsSignIn) {
      previous.engine.stop()
      previous.engine.start()
      return
    }
    // A different account, or the same one after its session expired: the engine keeps
    // "needs sign-in" for its lifetime, so open a fresh one (local data and outbox are kept).
    if (previous) {
      previous.engine.stop()
      previous.stopMaintenance()
      previous.store.db.close()
    }
    const session = await openSession(user)
    current.current = session
    setState({ status: "ready", session, justSignedUp: opts?.justSignedUp ?? false })
  }, [])

  useEffect(() => {
    let cancelled = false
    void (async () => {
      const result = await runStorageSelfTest({ database: phoneDatabase() })
      for (const line of result.details) console.log(`[self-test] ${line}`)
      console.log(`[self-test] ${result.ok ? "passed" : "FAILED"} in ${result.ms} ms`)
      if (cancelled) return
      if (!result.ok) {
        console.error(`[self-test] Storage is not safe on this build. Writes are disabled.\n${result.details.join("\n")}`)
        setState({ status: "unsafe" })
        return
      }
      const last = await readLastUser()
      if (last) {
        await startSession(last)
        const remote = await currentUser()
        if (!cancelled && remote && remote !== "offline") await saveLastUser(remote)
        return
      }
      const remote = await currentUser()
      if (cancelled) return
      if (remote && remote !== "offline") await startSession(remote)
      else setState({ status: "signed-out" })
    })().catch((e: unknown) => {
      console.error("Start-up failed", e)
      if (!cancelled) setState({ status: "signed-out" })
    })
    return () => {
      cancelled = true
    }
  }, [startSession])

  // Refresh the server's short-lived session cookie when the app comes back, so sync calls keep
  // using the cheap signed-cookie check on the server.
  useEffect(
    () =>
      environment.onForeground(() => {
        if (current.current) void authClient.getSession().catch(() => undefined)
      }),
    [],
  )

  const refreshUser = useCallback(async () => {
    const remote = await currentUser()
    if (remote && remote !== "offline" && current.current) {
      await saveLastUser(remote)
      const session = { ...current.current, user: remote }
      current.current = session
      setState((s) => ({ status: "ready", session, justSignedUp: s.status === "ready" ? s.justSignedUp : false }))
    }
  }, [])

  const signOut = useCallback(async () => {
    const session = current.current
    // Order matters: the push token is removed while the session cookie still works.
    const token = await SecureStore.getItemAsync(PUSH_TOKEN_KEY).catch(() => null)
    await unregisterNativePush({ token, baseUrl: API_URL, cookie: await sessionCookie().catch(() => "") })
    await signOutOfServer()
    if (session) {
      session.stopMaintenance()
      session.engine.stop()
      session.store.db.close()
      await deleteLocalData(session.user.id, phoneDatabase())
      try {
        const cleaned = wipeDeletedSqlite((file) => file.includes(`personal-${session.user.id}`))
        console.log(`Sign-out: wiped ${cleaned.join(", ") || "no files"}`)
      } catch (e) {
        console.warn("Could not compact the deleted database", e)
      }
    }
    await saveLastUser(null)
    current.current = null
    setState({ status: "signed-out" })
  }, [])

  const value = useMemo(() => ({ state, startSession, signOut, refreshUser }), [state, startSession, signOut, refreshUser])
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>
}

export function useSessionContext(): Ctx {
  const ctx = useContext(SessionContext)
  if (!ctx) throw new Error("useSessionContext outside SessionProvider")
  return ctx
}

/** The signed-in session. Only use inside screens that render after sign-in. */
export function useSession(): Session {
  const { state } = useSessionContext()
  if (state.status !== "ready") throw new Error("No session")
  return state.session
}

export function useSyncStatus(): SyncStatus {
  const { engine } = useSession()
  return useSyncExternalStore(engine.subscribe, engine.getStatus, engine.getStatus)
}
