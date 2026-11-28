#!/usr/bin/env node
// First job of .github/workflows/desktop-release.yml: is this tag ready to release?
// - the tag is desktop-vX.Y.Z and X.Y.Z is the version in apps/desktop/package.json,
//   src-tauri/tauri.conf.json, src-tauri/Cargo.toml and src-tauri/Cargo.lock;
// - docs/desktop-releases/X.Y.Z.md exists with a "### New" (or other) section of bullets;
// - apps/desktop/CHANGELOG.md has a "## X.Y.Z (YYYY-MM-DD)" entry;
// - plugins.updater.pubkey in tauri.conf.json is a real public key, not the placeholder.
// Usage: node check-version.mjs <tag>   (run from anywhere; paths are relative to the repo)
import { appendFileSync, existsSync, readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

export const PUBKEY_PLACEHOLDER = "REPLACE_WITH_THE_PUBLIC_KEY_FROM_pnpm_tauri_signer_generate"

export function checkRelease(tag, repo) {
  const problems = []
  const m = /^desktop-v(\d+\.\d+\.\d+)$/.exec(tag ?? "")
  if (!m) return { version: null, problems: [`The tag must look like desktop-v1.2.3, not ${tag}.`] }
  const version = m[1]
  const desktop = join(repo, "apps/desktop")
  const read = (p) => readFileSync(join(desktop, p), "utf8")

  const conf = JSON.parse(read("src-tauri/tauri.conf.json"))
  const found = {
    "apps/desktop/package.json": JSON.parse(read("package.json")).version,
    "apps/desktop/src-tauri/tauri.conf.json": conf.version,
    "apps/desktop/src-tauri/Cargo.toml": /^version = "([^"]*)"$/m.exec(read("src-tauri/Cargo.toml"))?.[1],
    "apps/desktop/src-tauri/Cargo.lock": /\[\[package\]\]\nname = "personal-desktop"\nversion = "([^"]*)"/.exec(read("src-tauri/Cargo.lock"))?.[1],
  }
  for (const [file, v] of Object.entries(found)) {
    if (v !== version) {
      problems.push(`${file} has version ${v}, the tag says ${version}. Run: pnpm --filter desktop bump ${version}`)
    }
  }

  const notesPath = join(repo, `docs/desktop-releases/${version}.md`)
  const notes = existsSync(notesPath) ? readFileSync(notesPath, "utf8") : ""
  if (!/^\s*[-*] \S/m.test(notes)) {
    problems.push(`Write the release notes in docs/desktop-releases/${version}.md first (a summary line, then ### New with bullets).`)
  }
  const escaped = version.replace(/\./g, "\\.")
  if (!new RegExp(`^## ${escaped} \\(\\d{4}-\\d{2}-\\d{2}\\)$`, "m").test(read("CHANGELOG.md"))) {
    problems.push(`Add "## ${version} (YYYY-MM-DD)" to apps/desktop/CHANGELOG.md first.`)
  }

  const pubkey = String(conf.plugins?.updater?.pubkey ?? "").trim()
  const decoded = Buffer.from(pubkey, "base64").toString("utf8")
  if (pubkey === PUBKEY_PLACEHOLDER || !decoded.startsWith("untrusted comment: minisign public key: ")) {
    problems.push(
      "plugins.updater.pubkey in apps/desktop/src-tauri/tauri.conf.json is still the placeholder (or not a public key). " +
        "Create the signing key first: docs/desktop-releasing.md, 'One-time setup', step 1.",
    )
  }
  return { version, problems }
}

function main() {
  const repo = join(dirname(fileURLToPath(import.meta.url)), "../../../..")
  const { version, problems } = checkRelease(process.argv[2], repo)
  if (problems.length) {
    for (const p of problems) console.error(`::error::${p}`)
    process.exit(1)
  }
  console.log(`Ready to release ${version}.`)
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `version=${version}\n`)
}

if (import.meta.url === `file://${process.argv[1]}`) main()
