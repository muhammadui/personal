// Tests for the release scripts. Run by `pnpm --filter desktop desktop:test` (node --test).
// Signatures here are fake minisign texts: the scripts only read their key id and trusted
// comment; the app checks the real signature.
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { test } from "node:test"
import { fileURLToPath } from "node:url"

import { check, keyId, trustedComment } from "./check-staging.mjs"
import { PUBKEY_PLACEHOLDER, checkRelease } from "./check-version.mjs"
import { RAW_BASE, permanentFiles, updateFiles } from "./stage.mjs"

const here = dirname(fileURLToPath(import.meta.url))
const repo = join(here, "../../../..")
const KEY = Buffer.from("0123456789abcdef", "hex")

function fakePubkey(key = KEY) {
  const raw = Buffer.concat([Buffer.from("Ed"), key, Buffer.alloc(32, 1)]).toString("base64")
  return Buffer.from(`untrusted comment: minisign public key: ${key.toString("hex").toUpperCase()}\n${raw}\n`).toString("base64")
}

function fakeSig(version, key = KEY) {
  const raw = Buffer.concat([Buffer.from("ED"), key, Buffer.alloc(64, 2)]).toString("base64")
  const text = `untrusted comment: signature from tauri secret key\n${raw}\ntrusted comment: timestamp:1\tfile:x\tversion:${version}\n${Buffer.alloc(64, 3).toString("base64")}\n`
  return Buffer.from(text).toString("base64")
}

/** A staging folder as the build jobs leave it, then staged. */
function staged(version, { sigVersion = version, key = KEY } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "personal-stage-"))
  for (const { file } of updateFiles(version)) {
    writeFileSync(join(dir, file), "update")
    writeFileSync(join(dir, `${file}.sig`), fakeSig(sigVersion, key))
  }
  writeFileSync(join(dir, `personal_${version}_mac-universal.dmg`), "dmg")
  const notes = join(dir, "..", `notes-${version}-${Date.now()}.md`)
  writeFileSync(notes, "Summary.\n\n### New\n- **Thing.** More.\n")
  execFileSync(process.execPath, [join(here, "stage.mjs"), dir, version, notes, join(repo, "apps/desktop/CHANGELOG.md")], { stdio: "pipe" })
  rmSync(notes)
  return dir
}

test("key id and trusted comment are read from minisign texts", () => {
  assert.equal(keyId(fakePubkey()), "0123456789abcdef")
  assert.equal(keyId(fakeSig("1.0.0")), "0123456789abcdef")
  assert.equal(trustedComment(fakeSig("1.0.0")), "timestamp:1\tfile:x\tversion:1.0.0")
  assert.equal(keyId("not base64 at all"), null)
})

test("a staged release passes the safety gate", () => {
  const dir = staged("0.2.0")
  try {
    const { problems, names } = check(dir, "0.2.0", fakePubkey())
    assert.deepEqual(problems, [])
    for (const [, permanent] of permanentFiles("0.2.0")) assert.ok(names.includes(permanent), permanent)
    assert.ok(!names.includes("personal_0.2.0_mac-universal.dmg"), "the versioned dmg becomes Personal.dmg")
    const latest = JSON.parse(readFileSync(join(dir, "latest.json"), "utf8"))
    assert.equal(latest.version, "0.2.0")
    assert.deepEqual(Object.keys(latest.platforms).sort(), ["darwin-aarch64", "darwin-x86_64", "linux-x86_64-appimage", "linux-x86_64-deb", "windows-x86_64"])
    assert.equal(latest.platforms["windows-x86_64"].url, `${RAW_BASE}personal_0.2.0_x64-setup.exe`)
    assert.match(latest.notes, /### New/)
    assert.match(readFileSync(join(dir, "README.md"), "utf8"), /Personal-Setup-x64\.exe/)
  } finally {
    rmSync(dir, { recursive: true })
  }
})

test("the gate refuses unexpected, oversized or wrongly signed files", () => {
  const cases = [
    ["a stray file", (dir) => writeFileSync(join(dir, "secrets.env"), "x"), /not allowed in the public repo: secrets.env/],
    ["a big file", (dir) => writeFileSync(join(dir, "Personal-Setup-x64.exe"), Buffer.alloc(95 * 1024 * 1024)), /limit is 95 MB/],
    ["a missing signature", (dir) => rmSync(join(dir, "personal_0.2.0_amd64.deb.sig")), /missing personal_0.2.0_amd64.deb.sig/],
    [
      "a URL outside the repo",
      (dir) => {
        const latest = JSON.parse(readFileSync(join(dir, "latest.json"), "utf8"))
        latest.platforms["windows-x86_64"].url = "https://example.com/personal_0.2.0_x64-setup.exe"
        writeFileSync(join(dir, "latest.json"), JSON.stringify(latest))
      },
      /does not point at a versioned file here/,
    ],
    [
      "a permanent name in latest.json",
      (dir) => {
        const latest = JSON.parse(readFileSync(join(dir, "latest.json"), "utf8"))
        latest.platforms["windows-x86_64"].url = `${RAW_BASE}Personal-Setup-x64.exe`
        writeFileSync(join(dir, "latest.json"), JSON.stringify(latest))
      },
      /does not point at a versioned file here/,
    ],
  ]
  for (const [name, spoil, expected] of cases) {
    const dir = staged("0.2.0")
    try {
      spoil(dir)
      const { problems } = check(dir, "0.2.0", fakePubkey())
      assert.ok(problems.some((p) => expected.test(p)), `${name}: ${problems.join("; ")}`)
    } finally {
      rmSync(dir, { recursive: true })
    }
  }
})

test("signatures must be bound to this version and made with the app's key", () => {
  let dir = staged("0.2.0", { sigVersion: "0.1.0" })
  try {
    assert.ok(check(dir, "0.2.0", fakePubkey()).problems.some((p) => /not bound to version 0.2.0/.test(p)))
  } finally {
    rmSync(dir, { recursive: true })
  }
  dir = staged("0.2.0", { key: Buffer.from("fedcba9876543210", "hex") })
  try {
    assert.ok(check(dir, "0.2.0", fakePubkey()).problems.some((p) => /not signed with the key in tauri.conf.json/.test(p)))
    assert.ok(check(dir, "0.2.0", PUBKEY_PLACEHOLDER).problems.some((p) => /not a minisign public key/.test(p)))
  } finally {
    rmSync(dir, { recursive: true })
  }
})

test("a release needs matching versions, notes, a changelog entry and the real public key", () => {
  const copy = mkdtempSync(join(tmpdir(), "personal-repo-"))
  try {
    cpSync(join(repo, "apps/desktop/package.json"), join(copy, "apps/desktop/package.json"))
    cpSync(join(repo, "apps/desktop/CHANGELOG.md"), join(copy, "apps/desktop/CHANGELOG.md"))
    for (const f of ["tauri.conf.json", "Cargo.toml", "Cargo.lock"]) {
      cpSync(join(repo, "apps/desktop/src-tauri", f), join(copy, "apps/desktop/src-tauri", f))
    }
    cpSync(join(repo, "docs/desktop-releases"), join(copy, "docs/desktop-releases"), { recursive: true })
    const version = JSON.parse(readFileSync(join(copy, "apps/desktop/package.json"), "utf8")).version
    const confPath = join(copy, "apps/desktop/src-tauri/tauri.conf.json")
    const conf = JSON.parse(readFileSync(confPath, "utf8"))

    assert.match(checkRelease("v1.0.0", copy).problems[0], /must look like desktop-v1.2.3/)
    conf.plugins.updater.pubkey = PUBKEY_PLACEHOLDER
    writeFileSync(confPath, JSON.stringify(conf))
    assert.ok(checkRelease(`desktop-v${version}`, copy).problems.some((p) => /still the placeholder/.test(p)))

    conf.plugins.updater.pubkey = fakePubkey()
    writeFileSync(confPath, JSON.stringify(conf))
    assert.deepEqual(checkRelease(`desktop-v${version}`, copy).problems, [])

    const later = checkRelease("desktop-v9.9.9", copy).problems.join("\n")
    assert.match(later, /package.json has version/)
    assert.match(later, /Cargo.lock has version/)
    assert.match(later, /docs\/desktop-releases\/9.9.9.md/)
    assert.match(later, /## 9.9.9 \(YYYY-MM-DD\)/)
  } finally {
    rmSync(copy, { recursive: true })
  }
})

test("bump-version sets the same version in every file", () => {
  const copy = mkdtempSync(join(tmpdir(), "personal-bump-"))
  try {
    cpSync(join(repo, "apps/desktop/package.json"), join(copy, "package.json"))
    cpSync(join(repo, "apps/desktop/scripts/bump-version.mjs"), join(copy, "scripts/bump-version.mjs"))
    for (const f of ["tauri.conf.json", "Cargo.toml", "Cargo.lock"]) cpSync(join(repo, "apps/desktop/src-tauri", f), join(copy, "src-tauri", f))
    execFileSync(process.execPath, [join(copy, "scripts/bump-version.mjs"), "7.8.9"], { stdio: "pipe" })
    assert.equal(JSON.parse(readFileSync(join(copy, "package.json"), "utf8")).version, "7.8.9")
    assert.equal(JSON.parse(readFileSync(join(copy, "src-tauri/tauri.conf.json"), "utf8")).version, "7.8.9")
    assert.match(readFileSync(join(copy, "src-tauri/Cargo.toml"), "utf8"), /^version = "7\.8\.9"$/m)
    assert.match(readFileSync(join(copy, "src-tauri/Cargo.lock"), "utf8"), /name = "personal-desktop"\nversion = "7\.8\.9"/)
    // Nothing else changed version.
    const lock = readFileSync(join(copy, "src-tauri/Cargo.lock"), "utf8")
    assert.equal((lock.match(/version = "7\.8\.9"/g) ?? []).length, 1)
    assert.throws(() => execFileSync(process.execPath, [join(copy, "scripts/bump-version.mjs"), "v1"], { stdio: "pipe" }))
  } finally {
    rmSync(copy, { recursive: true })
  }
})
