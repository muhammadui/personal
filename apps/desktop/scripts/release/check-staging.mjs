#!/usr/bin/env node
// CI safety gate before anything is pushed to the PUBLIC releases repo.
// Fails unless the folder holds only latest.json, README.md, CHANGELOG.md, the update files
// (*.app.tar.gz, *.exe, *.AppImage, *.deb) with their *.sig, and the Mac disk image (*.dmg);
// every file is a plain file under 95 MB; every update file has its .sig; and latest.json points
// only at versioned files here, with signatures made by the app's key and bound to its version.
// Usage: node check-staging.mjs <staging-dir> <x.y.z> <tauri.conf.json> [base-url]
import { lstatSync, readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"

import { RAW_BASE, permanentFiles, updateFiles } from "./stage.mjs"

const MAX_BYTES = 95 * 1024 * 1024
const NAME = /^[A-Za-z0-9._-]+$/
const UPDATE_EXT = [".app.tar.gz", ".exe", ".AppImage", ".deb"]

/** The 8-byte key id inside a minisign public key or signature (both base64 of the text form). */
export function keyId(base64Text) {
  const lines = Buffer.from(String(base64Text ?? ""), "base64").toString("utf8").split("\n")
  const raw = Buffer.from(lines[1] ?? "", "base64")
  return raw.length >= 10 ? raw.subarray(2, 10).toString("hex") : null
}

/** The trusted comment of a minisign signature, which the signature covers. */
export function trustedComment(base64Text) {
  const text = Buffer.from(String(base64Text ?? ""), "base64").toString("utf8")
  return text.match(/^trusted comment: (.*)$/m)?.[1] ?? ""
}

export function check(dir, version, pubkey, base = RAW_BASE) {
  const problems = []
  const names = readdirSync(dir)
  const isUpdate = (n) => UPDATE_EXT.some((ext) => n.endsWith(ext))
  for (const name of names) {
    const st = lstatSync(join(dir, name))
    const allowed =
      ["latest.json", "README.md", "CHANGELOG.md"].includes(name) ||
      ((isUpdate(name) || name.endsWith(".dmg") || name.endsWith(".sig")) && NAME.test(name))
    if (!allowed) problems.push(`not allowed in the public repo: ${name}`)
    if (!st.isFile()) problems.push(`not a plain file: ${name}`)
    else if (st.size >= MAX_BYTES) problems.push(`${name} is ${(st.size / 1024 / 1024).toFixed(1)} MB; the limit is 95 MB`)
  }

  const required = ["latest.json", "README.md", "CHANGELOG.md"]
  for (const { file } of updateFiles(version)) required.push(file, `${file}.sig`)
  for (const [, permanent] of permanentFiles(version)) required.push(permanent)
  for (const r of required) if (!names.includes(r)) problems.push(`missing ${r}`)
  for (const u of names.filter(isUpdate)) {
    // Permanent-name copies of update files are for first installs and carry no signature.
    const permanent = permanentFiles(version).some(([, p]) => p === u)
    if (!permanent && !names.includes(`${u}.sig`)) problems.push(`missing ${u}.sig`)
  }
  for (const sig of names.filter((n) => n.endsWith(".sig"))) {
    if (!names.includes(sig.slice(0, -4))) problems.push(`${sig} has no update file`)
  }

  const wantKey = keyId(pubkey)
  if (!wantKey) problems.push("the public key in tauri.conf.json is not a minisign public key")
  if (names.includes("latest.json")) {
    try {
      const latest = JSON.parse(readFileSync(join(dir, "latest.json"), "utf8"))
      if (latest.version !== version) problems.push(`latest.json says ${latest.version}, the release is ${version}`)
      const entries = Object.entries(latest.platforms ?? {})
      if (entries.length === 0) problems.push("latest.json has no platforms")
      for (const [key, p] of entries) {
        const file = typeof p?.url === "string" && p.url.startsWith(base) ? p.url.slice(base.length) : null
        if (!file || !names.includes(file) || !file.includes(`_${version}_`)) {
          problems.push(`latest.json ${key} does not point at a versioned file here: ${p?.url}`)
        }
        if (file && names.includes(`${file}.sig`) && readFileSync(join(dir, `${file}.sig`), "utf8").trim() !== p.signature) {
          problems.push(`latest.json ${key} signature differs from ${file}.sig`)
        }
        // The app requires the signature to name the version it was signed for.
        if (!trustedComment(p?.signature).split("\t").includes(`version:${version}`)) {
          problems.push(`latest.json ${key} signature is missing or not bound to version ${version}`)
        }
        if (wantKey && keyId(p?.signature) !== wantKey) {
          problems.push(`latest.json ${key} is not signed with the key in tauri.conf.json`)
        }
      }
    } catch (e) {
      problems.push(`latest.json is not valid JSON: ${e.message}`)
    }
  }
  return { names, problems }
}

function main() {
  const [dir, version, confPath, base] = process.argv.slice(2)
  if (!dir || !version || !confPath) {
    console.error("Usage: node check-staging.mjs <staging-dir> <x.y.z> <tauri.conf.json> [base-url]")
    process.exit(1)
  }
  const pubkey = JSON.parse(readFileSync(confPath, "utf8")).plugins?.updater?.pubkey
  const { names, problems } = check(dir, version, pubkey, base)
  if (problems.length) {
    for (const p of problems) console.error(`::error::${p}`)
    console.error("Nothing was pushed.")
    process.exit(1)
  }
  console.log(`Staging folder is safe to publish: ${names.sort().join(", ")}`)
}

if (import.meta.url === `file://${process.argv[1]}`) main()
