// Node's crypto.argon2, for tests: react-native-quick-crypto copies its API, so it stands in for
// the native module (src/crypto/quick-crypto-argon2.test.ts). Kept in .mjs so the app's tsconfig
// does not need Node types.
export { argon2 as nodeArgon2 } from "node:crypto"
