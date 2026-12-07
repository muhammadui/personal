import { Redirect } from "expo-router"
import { useSessionContext } from "../session/session-provider"

/**
 * The front door: Today, or while signed out the (app) welcome screen, where the (app) layout
 * shows sign-in. Redirecting to guarded Today while signed out looped back here for ever.
 */
export default function Home() {
  const { state } = useSessionContext()
  return <Redirect href={state.status === "ready" ? "/today" : "/welcome"} />
}
