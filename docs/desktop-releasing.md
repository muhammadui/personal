# Releasing the desktop app

The desktop app updates itself the way the owner's Shop POS app does (`~/Projects/pos-inventory-app`). Built in N-C3. Before the first release, do the one-time setup below; until then the app never checks for updates and the release workflow stops with an error.

## What gets updated, and how often

The desktop app is a thin shell around the live site (`desktop.md`). Notes, tasks and every screen come from the site, so **web deploys reach desktop users straight away, with no desktop release**. A desktop release is needed only when the shell itself changes: the tray, the shortcut, notifications, the update window, a security fix in Tauri. Expect a few a year.

## What the person using the app sees

1. About 30 seconds after the app starts, and then every 6 hours, the app checks for a newer version (after a failed check, for example with no internet, it tries again after 30 minutes). The tray menu also has **Check for updates…**. Nothing downloads on its own.
2. When there is a newer version, a small window opens: **"Update available: Personal 0.2.0"**, with up to three highlights (the bold lead phrases of the first bullets in the release notes' New section) and three buttons:
   - **Download and install**: downloads the update and checks its signature.
   - **Read all changes**: opens the changelog in the browser (`CHANGELOG.md` in the public releases repo).
   - **Later**: closes the window until the next check.
3. While it downloads, the window shows the progress. It can be closed; it comes back when the download is done.
4. Then: **"Personal 0.2.0 is ready. Restart to update."** with **Restart now** and **Later**.
5. After the restart, a one-time **"What's new in Personal 0.2.0"** window shows that version's entry from `apps/desktop/CHANGELOG.md`, which is bundled into the app. A new install shows nothing.

Updates replace only the program. The webview data (notes, the outbox, the sign-in) lives in a separate folder per app identifier and is never touched (`desktop.md`, "Where the data lives").

### How it is built

- All update logic is in Rust: `apps/desktop/src-tauri/src/updater.rs` (checking, downloading, installing) and `changelog.rs` (highlights and What's new).
- The window is a page bundled with the shell: `apps/desktop/fallback/update.html`, `update.css`, `update.js`. It uses the design tokens and lucide icons, follows the computer's light or dark mode and respects reduced motion.
- Only that window may call the update commands (`capabilities/update.json`, which has no internet addresses). The site still reaches only `notify` and `page_ready` (`capabilities/site.json`). A Rust test checks both.

## How the update is trusted

- The app reads one file, `latest.json`, from a fixed address written into the app (`plugins.updater.endpoints` in `tauri.conf.json`): `https://raw.githubusercontent.com/muhammadui/personal-desktop-releases/main/latest.json`.
- `latest.json` lists the new version, its notes and, for each platform, the download address and a **signature**.
- The app has a **public key** built in (`plugins.updater.pubkey`). It installs a download only if the signature matches that key, and only when the signature names the same version as `latest.json` (`requireSignedVersion: true`). So a tampered `latest.json` cannot pass off an old build as new.
- The matching **private key** signs each release in GitHub Actions and is never in the repo.
- Every download address must start with the releases folder address, or it is refused before downloading.
- Only https, and no downgrades.
- A Rust test (`updater_config_is_locked_down`) fails if any of this is loosened.

Checked on this Mac (2026-11-28) with a development key and a local server: a tampered file was refused ("The signature verification failed"), a `latest.json` announcing 0.1.2 with the signed 0.1.1 file was refused ("signed for version 0.1.1 but the update endpoint announced version 0.1.2"), and a download address outside the releases folder was refused before downloading. In each case the app stayed on 0.1.0.

## Where the files are hosted ($0)

A separate **public GitHub repository**, `muhammadui/personal-desktop-releases`, holds only:

- `latest.json`, `README.md` (download links) and `CHANGELOG.md` (what Read all changes opens)
- the update files with their `.sig` signatures:
  - macOS (Apple Silicon and Intel): `personal_X.Y.Z_mac-universal.app.tar.gz`
  - Windows: `personal_X.Y.Z_x64-setup.exe` (also the first-install installer)
  - Linux: `personal_X.Y.Z_amd64.AppImage` and `personal_X.Y.Z_amd64.deb` (each install updates from its own format)
- first-install copies under permanent names, for download links: `Personal.dmg`, `Personal-Setup-x64.exe`, `Personal-x86_64.AppImage`, `Personal_amd64.deb`

`latest.json` points at the versioned names, so the app never pairs a new signature with an older cached copy of a permanent-name file. Each release replaces the repo's contents with one new commit (force-pushed), so it never grows. The source repo can stay private.

## The release workflow

`.github/workflows/desktop-release.yml` runs when a tag like `desktop-v0.2.0` is pushed (a separate prefix, so web work never starts it):

1. **Check** (`scripts/release/check-version.mjs`): the tag matches the version in `apps/desktop/package.json`, `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml` and `Cargo.lock`; `docs/desktop-releases/X.Y.Z.md` and a `## X.Y.Z (date)` entry in `apps/desktop/CHANGELOG.md` exist; and the public key is not the placeholder.
2. **Tests**: `pnpm typecheck`, `pnpm lint`, `cargo test`, `cargo clippy -- -D warnings`, and the release-script tests.
3. **Build**, one job per platform, with no secrets: macOS Universal `.app` and `.dmg`, Windows x64 NSIS installer (with the WebView2 bootstrapper), Linux AppImage and `.deb`.
4. **Sign**: a separate step in each build job, the only step that sees the signing key, signs each update file bound to the version (`tauri signer sign --app-version X.Y.Z`).
5. **Publish**: writes `latest.json` (`scripts/release/stage.mjs`), runs the safety gate (`scripts/release/check-staging.mjs`: only the expected file types, each under 95 MB, versioned names in `latest.json`, every signature bound to this version and made with the key in `tauri.conf.json`), then force-pushes to the releases repo with a deploy key.

If any step fails, nothing is published and everyone keeps their current version.

## One-time setup (the owner, once)

Never put these keys in the repo, a log or a chat.

### 1. The updater signing key

On your Mac, in the repo folder:

```sh
pnpm --filter desktop tauri signer generate -w ~/.tauri/personal-desktop.key
```

Choose a password when asked. This makes two files: `~/.tauri/personal-desktop.key` (private) and `~/.tauri/personal-desktop.key.pub` (public).

1. Show the public key: `cat ~/.tauri/personal-desktop.key.pub`. It is one long line of letters and numbers.
2. Open `apps/desktop/src-tauri/tauri.conf.json`. Under `plugins` > `updater` > `pubkey`, replace `REPLACE_WITH_THE_PUBLIC_KEY_FROM_pnpm_tauri_signer_generate` with that line (keep the quotes). Run `pnpm --filter desktop desktop:test`, then commit. The public key is safe to publish.
3. On GitHub, open the source repo, then Settings > Secrets and variables > Actions > New repository secret, and add:
   - `TAURI_SIGNING_PRIVATE_KEY`: the whole contents of `~/.tauri/personal-desktop.key`
   - `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`: the password you chose
4. Copy `~/.tauri/personal-desktop.key` and the password into your password manager or onto a USB drive kept somewhere safe. **If the key or password is lost, installed apps can no longer update themselves**, and everyone has to download a new installer by hand.

### 2. The releases repo and its deploy key

1. On GitHub, create the **public** repo `personal-desktop-releases` under `muhammadui`. Leave it empty (no README).
2. On your Mac: `ssh-keygen -t ed25519 -N "" -C personal-desktop-releases -f ~/.ssh/personal_desktop_releases`
3. In the releases repo: Settings > Deploy keys > Add deploy key. Paste the contents of `~/.ssh/personal_desktop_releases.pub` and tick **Allow write access**.
4. In the source repo: add the Actions secret `RELEASES_DEPLOY_KEY` with the contents of `~/.ssh/personal_desktop_releases` (the file without `.pub`).

This key can write to the releases repo only.

### Optional, later, and not free

- **Apple Developer ID** ($99 a year), to sign and notarise the Mac app. Without it, the Mac app is ad-hoc signed, as Shop POS is: the first open needs right-click > Open (or System Settings > Privacy & Security > Open Anyway). Updates install without that step.
- **Windows code signing certificate**, to stop SmartScreen's "Windows protected your PC" on first install. Without it, choose More info > Run anyway once.

## Making a release

1. **Bump the version** (it must be higher than the one people have):
   ```sh
   pnpm --filter desktop bump 0.2.0
   ```
   This sets the same version in `apps/desktop/package.json`, `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml` and `Cargo.lock`.
2. **Write the release notes** in `docs/desktop-releases/0.2.0.md`: a one-line summary, then `### New`, `### Improved` and `### Fixed` (leave out empty ones). Start each New bullet with a short bold phrase, like `- **Faster start.** Personal opens sooner.` The first three bold phrases become the highlights in the update window. The file is published, so write nothing private.
3. **Add the changelog entry** at the top of `apps/desktop/CHANGELOG.md`: `## 0.2.0 (YYYY-MM-DD)` with the same sections and one plain-English bullet per change. This is what "What's new" shows after the update. `pnpm --filter desktop desktop:test` fails if the entry or the notes are missing.
4. **Commit, tag and push the tag:**
   ```sh
   git add apps/desktop docs/desktop-releases/0.2.0.md
   git commit -m "Desktop 0.2.0"
   git push
   git tag desktop-v0.2.0
   git push origin desktop-v0.2.0
   ```
5. **Wait for the workflow** (Actions tab, "Desktop release", about 20 minutes). When it is green, every desktop app offers the update at its next check. To see it at once, choose Check for updates… in the tray menu.

If it fails: fix the problem, delete the tag (`git tag -d desktop-v0.2.0` and `git push origin :desktop-v0.2.0`), and tag again.

## Testing the updater on your own computer

Debug builds can be pointed at a local server; release builds cannot (the override is compiled out). This is how N-C3 was checked:

1. Make a throwaway key outside the repo: `pnpm --filter desktop tauri signer generate -w /tmp/dev.key -p devpass --ci`.
2. Write a config file outside the repo with a test identifier and that public key, for example `/tmp/dev.conf.json`: `{"identifier":"com.muhammadbniu.personal.updatetest","plugins":{"updater":{"pubkey":"<contents of /tmp/dev.key.pub>"}}}`.
3. Build 0.1.0: `pnpm --filter desktop tauri build --debug --bundles app --config /tmp/dev.conf.json`, and copy `Personal.app` somewhere to "install" it.
4. Bump to 0.1.1 and add a test changelog entry (undo both afterwards), build again, then pack and sign it:
   `COPYFILE_DISABLE=1 tar --no-xattrs -czf personal_0.1.1_mac-universal.app.tar.gz -C src-tauri/target/debug/bundle/macos Personal.app`, then
   `pnpm --filter desktop tauri signer sign --app-version 0.1.1 -f /tmp/dev.key -p devpass personal_0.1.1_mac-universal.app.tar.gz`.
5. Serve a `latest.json` (version 0.1.1, `darwin-aarch64` and `darwin-x86_64` pointing at the file, `signature` = the `.sig` contents) with `python3 -m http.server 8765 --bind 127.0.0.1`.
6. Run the installed 0.1.0 with `PERSONAL_UPDATER_ENDPOINT=http://127.0.0.1:8765/latest.json`. With `PERSONAL_DESKTOP_PROBE=1` the log shows what the update window shows, and `PERSONAL_DESKTOP_PROBE_UPDATE_SCRIPT=<file>` runs a script in it once (to press a button).
7. Remove the test app, `~/Library/Application Support/com.muhammadbniu.personal.updatetest`, `~/Library/WebKit/com.muhammadbniu.personal.updatetest` and the keys afterwards.
