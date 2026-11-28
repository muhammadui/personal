#!/usr/bin/env node
// CI only (.github/workflows/desktop-release.yml), after the build jobs. The staging folder holds
// the versioned update files with their .sig files, and the Mac disk image:
//   personal_X.Y.Z_mac-universal.app.tar.gz(.sig)   macOS update (Apple Silicon and Intel)
//   personal_X.Y.Z_mac-universal.dmg               macOS first install
//   personal_X.Y.Z_x64-setup.exe(.sig)             Windows update and first install
//   personal_X.Y.Z_amd64.AppImage(.sig)            Linux update (AppImage installs)
//   personal_X.Y.Z_amd64.deb(.sig)                 Linux update (.deb installs) and first install
// This adds:
//   - first-install copies under permanent names (Personal.dmg, Personal-Setup-x64.exe,
//     Personal-x86_64.AppImage, Personal_amd64.deb) for download links that always give the
//     latest version (the versioned .dmg becomes Personal.dmg);
//   - latest.json, pointing at the versioned files, so a cached old copy of a permanent-name file
//     can never be paired with a new signature;
//   - CHANGELOG.md (what "Read all changes" opens) and README.md with the download links.
// Usage: node stage.mjs <staging-dir> <x.y.z> <notes-file> <changelog-file> [base-url]
// base-url is only for local tests; the default is the public releases repo.
import { copyFileSync, existsSync, readFileSync, renameSync, writeFileSync } from "node:fs"
import { join } from "node:path"

export const RAW_BASE = "https://raw.githubusercontent.com/muhammadui/personal-desktop-releases/main/"

/** The update files of a version and the updater platform keys each one serves. */
export function updateFiles(version) {
  return [
    { file: `personal_${version}_mac-universal.app.tar.gz`, keys: ["darwin-aarch64", "darwin-x86_64"] },
    { file: `personal_${version}_x64-setup.exe`, keys: ["windows-x86_64"] },
    { file: `personal_${version}_amd64.AppImage`, keys: ["linux-x86_64-appimage"] },
    { file: `personal_${version}_amd64.deb`, keys: ["linux-x86_64-deb"] },
  ]
}

/** First-install files under permanent names: [versioned source, permanent name, move instead of copy]. */
export function permanentFiles(version) {
  return [
    [`personal_${version}_mac-universal.dmg`, "Personal.dmg", true],
    [`personal_${version}_x64-setup.exe`, "Personal-Setup-x64.exe", false],
    [`personal_${version}_amd64.AppImage`, "Personal-x86_64.AppImage", false],
    [`personal_${version}_amd64.deb`, "Personal_amd64.deb", false],
  ]
}

function fail(message) {
  console.error(message)
  process.exit(1)
}

function main() {
  const [dir, version, notesFile, changelogFile, base = RAW_BASE] = process.argv.slice(2)
  if (!dir || !/^\d+\.\d+\.\d+$/.test(version ?? "") || !notesFile || !changelogFile) {
    fail("Usage: node stage.mjs <staging-dir> <x.y.z> <notes-file> <changelog-file> [base-url]")
  }
  const notes = readFileSync(notesFile, "utf8").trim()
  if (!notes) fail(`The release notes in ${notesFile} are empty.`)

  const platforms = {}
  for (const { file, keys } of updateFiles(version)) {
    for (const f of [file, `${file}.sig`]) if (!existsSync(join(dir, f))) fail(`Missing ${f} in ${dir}.`)
    const signature = readFileSync(join(dir, `${file}.sig`), "utf8").trim()
    for (const key of keys) platforms[key] = { signature, url: base + file }
  }
  for (const [from, to, move] of permanentFiles(version)) {
    if (!existsSync(join(dir, from))) fail(`Missing ${from} in ${dir}.`)
    if (move) renameSync(join(dir, from), join(dir, to))
    else copyFileSync(join(dir, from), join(dir, to))
  }

  const latest = {
    version,
    notes,
    pub_date: new Date().toISOString().replace(/\.\d{3}Z$/, "Z"),
    platforms,
  }
  writeFileSync(join(dir, "latest.json"), JSON.stringify(latest, null, 2) + "\n")
  copyFileSync(changelogFile, join(dir, "CHANGELOG.md"))

  const readme = `# Personal for desktop

Installers and update files for the Personal desktop app. Personal keeps your notes, tasks and reminders on your computer and syncs them across your devices.

Latest version: ${version}. What changed: [CHANGELOG.md](CHANGELOG.md).

- Mac (Apple Silicon and Intel, macOS 11 or newer): ${base}Personal.dmg
- Windows (64-bit): ${base}Personal-Setup-x64.exe
- Linux AppImage (x86_64): ${base}Personal-x86_64.AppImage
- Linux Debian or Ubuntu package (amd64): ${base}Personal_amd64.deb

On a Mac, open the disk image and drag Personal to Applications. The first time, right-click Personal and choose Open (or open System Settings > Privacy & Security and choose Open Anyway).
On Windows, if "Windows protected your PC" appears, choose More info, then Run anyway.
On Linux, make the AppImage executable (chmod +x Personal-x86_64.AppImage), then open it.

Once installed, Personal finds its own updates.
`
  writeFileSync(join(dir, "README.md"), readme)
  console.log(`Staged ${version}: ${Object.keys(platforms).join(", ")}, permanent-name copies, latest.json, CHANGELOG.md, README.md`)
}

if (import.meta.url === `file://${process.argv[1]}`) main()
