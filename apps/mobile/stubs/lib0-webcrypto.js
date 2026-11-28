// lib0 (used by Yjs) picks a React Native build of `lib0/webcrypto` that needs the
// isomorphic-webcrypto package. The app already provides crypto.getRandomValues and
// crypto.subtle.digest (src/storage/polyfills.ts), so this does what lib0's browser build does,
// reading the global lazily so the polyfills are in place by the time it is used.
module.exports = {
  get subtle() {
    return globalThis.crypto.subtle
  },
  getRandomValues: (array) => globalThis.crypto.getRandomValues(array),
}
