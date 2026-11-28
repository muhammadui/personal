// Dexie keeps a transaction open across `await` by tracking it through promises (its "zone").
// That tracking breaks with Hermes' native async functions: after the first await the code
// runs outside the transaction, so a write and its outbox entry land in separate transactions.
// Compiling our own async functions to generators over the global Promise fixes it, because
// Dexie does follow those. Only our code (app + workspace packages) needs it; node_modules keep
// the default Hermes output. See docs/plans/storage-spike.md.
const ownCode = /[\\/](apps[\\/]mobile[\\/](src|index\.ts)|packages[\\/])/

module.exports = function (api) {
  api.cache(true)
  return {
    presets: ["babel-preset-expo"],
    overrides: [
      {
        test: (file) => typeof file === "string" && ownCode.test(file) && !file.includes("node_modules"),
        plugins: ["@babel/plugin-transform-async-to-generator"],
      },
    ],
  }
}
