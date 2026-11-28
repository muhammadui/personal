// @better-auth/expo/client imports expo-web-browser lazily, only for social sign-in, which this
// app does not offer. Metro resolves every import at build time, so this stub stands in for it
// instead of adding an unused native module. Calling it means social sign-in was attempted.
function unavailable() {
  throw new Error("Social sign-in is not available in this app.")
}
module.exports = { openAuthSessionAsync: unavailable, dismissAuthSession: unavailable }
