#!/usr/bin/env node
// Sets the desktop app's version in src-tauri/tauri.conf.json, src-tauri/Cargo.toml (and
// Cargo.lock) and package.json, all under apps/desktop. See docs/desktop-releasing.md.
// Usage: pnpm --filter desktop bump 0.2.0   (or: node apps/desktop/scripts/bump-version.mjs 0.2.0)
import { readFileSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const version = process.argv[2] ?? ""
if (!/^\d+\.\d+\.\d+$/.test(version)) {
  console.error("Give the new version as three numbers, for example: pnpm --filter desktop bump 0.2.0")
  process.exit(1)
}

const root = join(dirname(fileURLToPath(import.meta.url)), "..")

function edit(rel, pattern, replacement) {
  const path = join(root, rel)
  const before = readFileSync(path, "utf8")
  if (!pattern.test(before)) {
    console.error(`Could not find the version in apps/desktop/${rel}. Fix it by hand.`)
    process.exit(1)
  }
  writeFileSync(path, before.replace(pattern, replacement))
  console.log(`apps/desktop/${rel}: ${version}`)
}

// Only the first "version" key in each JSON file is the app's own.
edit("package.json", /"version": "[^"]*"/, `"version": "${version}"`)
edit("src-tauri/tauri.conf.json", /"version": "[^"]*"/, `"version": "${version}"`)
// The [package] version is the first line that starts with `version =`.
edit("src-tauri/Cargo.toml", /^version = "[^"]*"$/m, `version = "${version}"`)
edit(
  "src-tauri/Cargo.lock",
  /(\[\[package\]\]\nname = "personal-desktop"\nversion = )"[^"]*"/,
  `$1"${version}"`,
)
console.log(
  `Now add "## ${version} (YYYY-MM-DD)" to apps/desktop/CHANGELOG.md and write docs/desktop-releases/${version}.md.`,
)
