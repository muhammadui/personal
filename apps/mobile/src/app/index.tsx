import { Redirect } from "expo-router"

/** The front door: Today. The (app) layout shows sign-in first when needed. */
export default function Home() {
  return <Redirect href="/today" />
}
