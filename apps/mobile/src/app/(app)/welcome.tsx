/**
 * The one screen under (app) that needs no session. While signed out every other screen is
 * guarded, so expo-router lands here (and the layout draws sign-in over it) instead of bouncing
 * between "/" and "/today" for ever.
 */
export default function Welcome() {
  return null
}
