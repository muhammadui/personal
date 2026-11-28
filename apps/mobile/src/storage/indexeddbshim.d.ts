// The browser build is imported by path so Node (tests) does not pick indexeddbshim's Node build,
// which needs better-sqlite3. Its types are the package's default (browser) types.
declare module "indexeddbshim/src/browser-noninvasive.js" {
  export { default } from "indexeddbshim"
}
