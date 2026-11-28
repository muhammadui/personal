// Expo's default Metro config (it already handles the pnpm workspace), plus two stubs.
/* eslint-disable @typescript-eslint/no-require-imports -- Metro loads this file as CommonJS */
const path = require("node:path")
const { getDefaultConfig } = require("expo/metro-config")

const config = getDefaultConfig(__dirname)

const stubs = {
  "expo-web-browser": path.join(__dirname, "stubs/expo-web-browser.js"),
  "lib0/webcrypto": path.join(__dirname, "stubs/lib0-webcrypto.js"),
}
const resolveRequest = config.resolver.resolveRequest
config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (stubs[moduleName]) return { type: "sourceFile", filePath: stubs[moduleName] }
  return resolveRequest ? resolveRequest(context, moduleName, platform) : context.resolveRequest(context, moduleName, platform)
}

module.exports = config
