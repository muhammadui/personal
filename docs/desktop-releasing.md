# Releasing the desktop app (design)

Status: design only (N-C3). No keys, secrets, workflow or releases repo exist yet. It copies the pattern already working in the owner's Shop POS app (`~/Projects/pos-inventory-app`: `docs/RELEASING.md`, `.github/workflows/release.yml`, `src-tauri/src/updater.rs`, `src/features/update/`).

## What gets updated, and how often

The desktop app is a thin shell around the live site (`desktop.md`). Notes, tasks and every screen come from the site, so **web deploys reach desktop users straight away, with no desktop release**. A desktop release is only needed when the shell itself changes: the tray, the shortcut, notifications, a security fix in Tauri or the webview bridge. Expect a few a year.

## What the person using the app sees

1. Shortly after the app starts, and then every 6 hours while online, the app checks for a newer version. Nothing downloads on its own.
2. When there is one, a small notice appears: **"Update available: Personal 0.2.0"**, with up to three highlights (the first bullets of the release notes' New section) and three buttons:
   - **Download and install**: downloads the update and checks its signature.
   - **Read all changes**: opens the changelog page in the browser.
   - **Later**: hides the notice until the next check.
3. When the download is done: **"Personal 0.2.0 is ready. Restart to update. Your notes stay as they are."** with **Restart now**.
4. After the restart, a one-time "What's new in 0.2.0" panel.

Updates replace only the program. The webview data (notes, the outbox, the sign-in) lives in a separate folder keyed by the app identifier and is never touched (`desktop.md`, "Where the data lives").

### Where the notice is shown

The page is the live site, and the site must not get updater rights (`capabilities/site.json` grants only `notify` and `page_ready`). Two ways, in order of preference:

- **A small native window of the shell** (a bundled page, like the offline page) that opens from the tray: "Update available" with the three buttons. The tray also gets a **Check for updates** item. This needs no change to the web app.
- Or the shell grants the site three more commands (`update_status`, `download_update`, `install_update`), and the web app shows the notice in its own design when `window.personalDesktop` has them.

Like Shop POS, all update logic stays in Rust (`updater.rs`). The page can only ask for the status, start the download and ask to restart.

## How the update is trusted

- The Tauri updater plugin (`tauri-plugin-updater`, official) reads one file, `latest.json`, from a fixed address written into the app.
- `latest.json` lists the new version, its notes and, for each platform, the download address and a **signature**.
- The app has a **public key** built in (`plugins.updater.pubkey` in `tauri.conf.json`). It installs a download only if the signature matches that key, and only when the signature names the same version as `latest.json` (`requireSignedVersion: true`), so an old build cannot be passed off as new.
- The matching **private key** signs each release in GitHub Actions and is never in the repo.
- Every download address must start with the releases folder address, or it is refused before downloading (Shop POS `download_url_allowed`).
- Downgrades are not allowed, and only https.

## Where the files are hosted ($0)

A separate **public GitHub repository**, `muhammadui/personal-desktop-releases`, holding only:

- `latest.json`
- the update files with their `.sig` signatures:
  - macOS: `personal_X.Y.Z_mac-universal.app.tar.gz`
  - Windows: `personal_X.Y.Z_x64-setup.exe` (also the first-install installer)
  - Linux: `personal_X.Y.Z_amd64.AppImage`
- first-install copies under permanent names, for download links on the website: `Personal.dmg`, `Personal-Setup-x64.exe`, `Personal-x86_64.AppImage`, `Personal_amd64.deb`
- `README.md` with the download links

The app reads `https://raw.githubusercontent.com/muhammadui/personal-desktop-releases/main/latest.json`. Each release replaces the repo's contents with one new commit (force-pushed), so it never grows. Every file must stay under GitHub's 100 MB limit; the shell's installers are about 5 to 15 MB. GitHub Releases on the same public repo would also work for free; the raw-file layout is kept because it is the one Shop POS already proves.

The source repo can stay private: only the releases repo is public.

## The release workflow

`.github/workflows/desktop-release.yml`, started by pushing a tag like `desktop-v0.2.0` (a separate tag prefix, so web work never starts it). Jobs:

1. **version**: the tag must match the version in `apps/desktop/src-tauri/tauri.conf.json`, `apps/desktop/src-tauri/Cargo.toml` and `apps/desktop/package.json`. `docs/desktop-releases/0.2.0.md` (notes) and a `## 0.2.0` entry in `apps/desktop/CHANGELOG.md` must exist.
2. **test**: `pnpm install --frozen-lockfile`, `pnpm typecheck`, `cargo test` and `cargo clippy -- -D warnings` for `apps/desktop/src-tauri`.
3. **build**, one job per platform, with no secrets in the environment:
   - `macos-latest`: `tauri build --target universal-apple-darwin --bundles app,dmg`, then pack the `.app` as `.app.tar.gz`
   - `windows-latest`: `tauri build --bundles nsis`, with the WebView2 bootstrapper embedded, as in Shop POS's online installer
   - `ubuntu-22.04`: install the Tauri system packages (`libwebkit2gtk-4.1-dev` and friends), `tauri build --bundles appimage,deb`
4. **sign**, a separate step in each build job that alone sees the signing secrets: `tauri signer sign --app-version X.Y.Z <file>` for each update file.
5. **publish**: download the artifacts, write `latest.json` from the notes (a small `stage.mjs`, like Shop POS's), run a safety check (only the expected file types, each under 95 MB, every signature bound to this version), then force-push to the releases repo with a deploy key.

If any step fails, nothing is published and everyone keeps their current version.

## Secrets the owner creates (once)

Never put these in the repo, a log or a chat. Keep an offline copy of the signing key: **if it is lost, existing installs can no longer update themselves** and everyone has to download a new installer by hand.

1. **Updater signing key.** On your Mac, in the repo:
   ```sh
   pnpm --filter desktop tauri signer generate -w ~/.tauri/personal-desktop.key
   ```
   Choose a password when asked. This makes two files: `personal-desktop.key` (private) and `personal-desktop.key.pub` (public).
   - Paste the contents of the `.pub` file into `plugins.updater.pubkey` in `apps/desktop/src-tauri/tauri.conf.json` and commit it. It is safe to publish.
   - In GitHub, open the source repo, then Settings > Secrets and variables > Actions > New repository secret:
     - `TAURI_SIGNING_PRIVATE_KEY`: the contents of `personal-desktop.key`
     - `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`: the password you chose
   - Copy `personal-desktop.key` and the password to your password manager or a USB drive kept somewhere safe.
2. **Releases repo and deploy key.**
   - Create the public repo `personal-desktop-releases` on GitHub (empty, no README).
   - On your Mac: `ssh-keygen -t ed25519 -N "" -C personal-desktop-releases -f ~/.ssh/personal_desktop_releases`
   - In the releases repo: Settings > Deploy keys > Add deploy key. Paste `~/.ssh/personal_desktop_releases.pub` and tick **Allow write access**.
   - In the source repo: add the secret `RELEASES_DEPLOY_KEY` with the contents of `~/.ssh/personal_desktop_releases` (the file without `.pub`).
   This key can write to the releases repo only.

Optional, later, and not free:

- **Apple Developer ID** ($99 a year), to sign and notarise the Mac app. Without it, the Mac app is ad-hoc signed, as Shop POS is: the first open needs right-click > Open (or System Settings > Privacy & Security > Open Anyway). Updates install without that step.
- **Windows code signing certificate**, to stop SmartScreen's "Windows protected your PC" on first install. Without it, choose More info > Run anyway once.

## Making a release (once set up)

1. Bump the version in the three files (a `bump-version.mjs` script, as in Shop POS).
2. Write `docs/desktop-releases/X.Y.Z.md`: a one-line summary, then `### New`, `### Improved` and `### Fixed`. Start each New bullet with a short bold phrase; the first three become the highlights. The file is published, so write nothing private.
3. Add the same entry to `apps/desktop/CHANGELOG.md`.
4. Commit, then `git tag desktop-vX.Y.Z` and `git push origin desktop-vX.Y.Z`.
5. Wait for the workflow. Every desktop app sees the update at its next check.

If it fails: fix it, delete the tag (`git tag -d desktop-vX.Y.Z`, `git push origin :desktop-vX.Y.Z`) and tag again.

## Before the first release

- Turn on `bundle.createUpdaterArtifacts` only in the workflow, so local builds need no key.
- Add a Rust test like Shop POS's `updater_config_is_locked_down`: one endpoint (the releases repo), `requireSignedVersion` on, no insecure-transport options, and the public key fingerprint fixed.
- Decide where the notice is shown (see "Where the notice is shown").
