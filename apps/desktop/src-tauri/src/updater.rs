//! Updates: found automatically, downloaded only when the person asks. Copied from Shop POS
//! (`~/Projects/pos-inventory-app/src-tauri/src/updater.rs`) without its owner, sale and backup
//! checks, which have no equivalent here. See docs/desktop-releasing.md.
//!
//! About 30 seconds after start and then every 6 hours, the shell asks the public releases repo
//! for `latest.json`. A newer version only opens the update window ("Update available", up to
//! three highlights, Download and install / Read all changes / Later). Nothing is downloaded until
//! the person presses Download and install. The download is checked against the public key in
//! `tauri.conf.json`, and its signature must name the version `latest.json` announced
//! (`requireSignedVersion`). It is installed only when the person presses Restart now.
//!
//! The update window is a page bundled with the shell (`fallback/update.html`), not the site.
//! Only that window may call the commands below (`capabilities/update.json`, and each command
//! checks the window label again), so the remote site gets no updater rights.
//!
//! Data: an update replaces only the program. The webview data (notes, the outbox, the sign-in)
//! lives in a separate folder per app identifier and is never touched.

use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use serde::Serialize;
use tauri::{AppHandle, Manager, Url, WebviewUrl, WebviewWindowBuilder, Window};
use tauri_plugin_opener::OpenerExt;
use tauri_plugin_updater::{Update, UpdaterExt};

use crate::changelog::{self, Entry};
use crate::site::is_bundled;

/// Every update file must come from here; `latest.json` is in the same place. Anything else in
/// `latest.json` is refused before downloading.
pub const RELEASES_BASE: &str = "https://raw.githubusercontent.com/muhammadui/personal-desktop-releases/main/";
/// The endpoint in `tauri.conf.json` (checked by a test).
pub const ENDPOINT: &str = "https://raw.githubusercontent.com/muhammadui/personal-desktop-releases/main/latest.json";
/// Read all changes: the changelog the release workflow publishes, opened in the system browser.
pub const CHANGELOG_URL: &str = "https://github.com/muhammadui/personal-desktop-releases/blob/main/CHANGELOG.md";
/// `plugins.updater.pubkey` until the owner pastes the real public key (docs/desktop-releasing.md).
/// While it is there the shell never checks for updates, and the release workflow refuses to run.
pub const PUBKEY_PLACEHOLDER: &str = "REPLACE_WITH_THE_PUBLIC_KEY_FROM_pnpm_tauri_signer_generate";
/// The label of the update window.
pub const WINDOW: &str = "update";
const PAGE: &str = "update.html";
/// Holds the last version whose "What's new" was shown, in the app data folder.
const SEEN_FILE: &str = "whats-new-seen";

const FIRST_CHECK_AFTER: Duration = Duration::from_secs(30);
const CHECK_EVERY: Duration = Duration::from_secs(6 * 60 * 60);
/// After a failed check (usually no internet), try again sooner.
const RETRY_AFTER_FAILURE: Duration = Duration::from_secs(30 * 60);
const TICK: Duration = Duration::from_secs(5);
const CHECK_TIMEOUT: Duration = Duration::from_secs(60);
const DOWNLOAD_TIMEOUT: Duration = Duration::from_secs(30 * 60);

const OFFLINE_MESSAGE: &str = "Could not reach the update server. Check the internet connection, then try again.";
const INVALID_MESSAGE: &str = "The update information is not valid, so nothing was downloaded.";
const DOWNLOAD_FAILED_MESSAGE: &str =
    "The update could not be downloaded or did not pass the safety check. Check the internet connection, then press Download and install again.";
const NOT_SET_UP_MESSAGE: &str = "Updates are not set up in this copy of Personal.";

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum UpdatePhase {
    /// Not checked since the app started.
    Idle,
    Checking,
    UpToDate,
    /// A newer version was found and waits for Download and install. `download_error` says why
    /// the last download attempt failed, if it did.
    #[serde(rename_all = "camelCase")]
    Available { version: String, download_error: Option<String> },
    /// `percent` is `None` while the size is not known yet.
    Downloading { version: String, percent: Option<u8> },
    Ready { version: String },
    Installing { version: String },
    /// Only after a check from the tray; automatic checks fail silently.
    Failed { message: String },
}

/// What the update window shows.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum View {
    Update,
    WhatsNew,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateStatus {
    pub current_version: String,
    pub phase: UpdatePhase,
    pub view: View,
    /// At most 3 one-line highlights of the version on offer (`changelog::highlights`).
    pub highlights: Vec<String>,
    /// This version's CHANGELOG.md entry, for the What's new view.
    pub whats_new: Option<Entry>,
}

struct Pending {
    update: Update,
    bytes: Vec<u8>,
}

struct Inner {
    phase: UpdatePhase,
    view: View,
    last_attempt: Option<Instant>,
    last_attempt_ok: bool,
    /// A check or download is running.
    busy: bool,
    /// The newer version found by the last check, not downloaded yet.
    found: Option<Update>,
    pending: Option<Pending>,
    /// Notes of the version found by the last check.
    notes: Option<String>,
}

/// Where updates come from.
#[derive(Debug, Clone)]
struct Source {
    endpoint: Url,
    /// Every download URL must start with this.
    base: String,
}

pub struct UpdaterState {
    inner: Mutex<Inner>,
    started: Instant,
    source: Source,
    /// False while `tauri.conf.json` still has `PUBKEY_PLACEHOLDER`.
    enabled: bool,
}

impl UpdaterState {
    pub fn new(app: &AppHandle) -> Self {
        let pubkey = app
            .config()
            .plugins
            .0
            .get("updater")
            .and_then(|u| u.get("pubkey"))
            .and_then(|k| k.as_str())
            .unwrap_or_default()
            .to_string();
        let enabled = pubkey_is_set(&pubkey);
        if !enabled {
            log::warn!("updates are off: plugins.updater.pubkey in tauri.conf.json is not set");
        }
        UpdaterState {
            inner: Mutex::new(Inner {
                phase: UpdatePhase::Idle,
                view: View::Update,
                last_attempt: None,
                last_attempt_ok: false,
                busy: false,
                found: None,
                pending: None,
                notes: None,
            }),
            started: Instant::now(),
            source: source(),
            enabled,
        }
    }

    fn lock(&self) -> std::sync::MutexGuard<'_, Inner> {
        // A panic while holding this lock cannot leave the data half-written in a harmful way.
        self.inner.lock().unwrap_or_else(|p| p.into_inner())
    }
}

pub fn pubkey_is_set(pubkey: &str) -> bool {
    let k = pubkey.trim();
    !k.is_empty() && k != PUBKEY_PLACEHOLDER
}

/// The releases repo. Debug builds only: `PERSONAL_UPDATER_ENDPOINT=http://127.0.0.1:8765/latest.json`
/// points the shell at a local server for the end-to-end test (docs/desktop-releasing.md).
/// Release builds have no way to change it.
fn source() -> Source {
    #[cfg(debug_assertions)]
    if let Ok(raw) = std::env::var("PERSONAL_UPDATER_ENDPOINT") {
        match Url::parse(&raw) {
            Ok(endpoint) => {
                let base = endpoint.as_str().rsplit_once('/').map(|(b, _)| format!("{b}/")).unwrap_or_default();
                log::warn!("debug build: checking for updates at {endpoint}");
                return Source { endpoint, base };
            }
            Err(e) => log::warn!("PERSONAL_UPDATER_ENDPOINT is not a URL: {e}"),
        }
    }
    Source { endpoint: Url::parse(ENDPOINT).expect("valid URL"), base: RELEASES_BASE.to_string() }
}

/// Only update files from the releases folder are downloaded.
pub fn download_url_allowed(url: &str, base: &str) -> bool {
    !base.is_empty() && url.starts_with(base) && !url[base.len()..].contains("..")
}

/// Whether the background loop should check now.
pub fn check_due(uptime: Duration, since_last_attempt: Option<Duration>, last_attempt_ok: bool) -> bool {
    match since_last_attempt {
        None => uptime >= FIRST_CHECK_AFTER,
        Some(elapsed) => elapsed >= if last_attempt_ok { CHECK_EVERY } else { RETRY_AFTER_FAILURE },
    }
}

fn percent(done: u64, total: Option<u64>) -> Option<u8> {
    match total {
        Some(t) if t > 0 => Some((done.min(t) * 100 / t) as u8),
        _ => None,
    }
}

/// Notes are shown only while a newer version is on offer, on its way, waiting or installing.
fn notes_for(phase: &UpdatePhase, notes: &Option<String>) -> Option<String> {
    match phase {
        UpdatePhase::Available { .. } | UpdatePhase::Downloading { .. } | UpdatePhase::Ready { .. } | UpdatePhase::Installing { .. } => {
            notes.clone()
        }
        _ => None,
    }
}

fn state(app: &AppHandle) -> &UpdaterState {
    app.state::<UpdaterState>().inner()
}

/// Tells the update window to read the status again.
fn changed(app: &AppHandle) {
    if let Some(w) = app.get_webview_window(WINDOW) {
        let _ = w.eval("window.personalUpdateChanged && window.personalUpdateChanged()");
    }
}

fn set_phase(app: &AppHandle, phase: UpdatePhase) {
    state(app).lock().phase = phase;
    changed(app);
}

/// Opens (or brings forward) the update window on `view`.
pub fn show_window(app: &AppHandle, view: View) {
    state(app).lock().view = view;
    if let Some(w) = app.get_webview_window(WINDOW) {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
        changed(app);
        return;
    }
    let built = WebviewWindowBuilder::new(app, WINDOW, WebviewUrl::App(PAGE.into()))
        .title("Personal")
        .inner_size(480.0, 420.0)
        .min_inner_size(400.0, 320.0)
        .center()
        .focused(true)
        // Only the bundled update page; it has no links of its own.
        .on_navigation(is_bundled)
        .build();
    if let Err(e) = built {
        log::warn!("could not open the update window: {e}");
    }
}

/// Ends a check or download: clears `busy` even on an early return.
struct BusyGuard<'a>(&'a AppHandle);

impl Drop for BusyGuard<'_> {
    fn drop(&mut self) {
        state(self.0).lock().busy = false;
        changed(self.0);
    }
}

/// Asks for `latest.json` and remembers a newer version. It never downloads. `manual` (the tray's
/// Check for updates) shows the result, including failures; an automatic check shows the window
/// only when it finds a newer version. Returns true when a newer version is on offer.
async fn check(app: &AppHandle, manual: bool) -> bool {
    let (before, source) = {
        let upd = state(app);
        if !upd.enabled {
            if manual {
                upd.lock().phase = UpdatePhase::Failed { message: NOT_SET_UP_MESSAGE.into() };
                changed(app);
            }
            return false;
        }
        let mut g = upd.lock();
        if g.busy || matches!(g.phase, UpdatePhase::Downloading { .. } | UpdatePhase::Ready { .. } | UpdatePhase::Installing { .. }) {
            return false;
        }
        g.busy = true;
        g.last_attempt = Some(Instant::now());
        let before = g.phase.clone();
        if manual {
            g.phase = UpdatePhase::Checking;
        }
        (before, upd.source.clone())
    };
    changed(app);
    let _guard = BusyGuard(app);

    let fail = |message: &str| {
        let upd = state(app);
        let mut g = upd.lock();
        g.last_attempt_ok = false;
        // Automatic checks fail silently: keep what was shown before.
        g.phase = if manual { UpdatePhase::Failed { message: message.into() } } else { before.clone() };
    };

    let found = match app.updater_builder().timeout(CHECK_TIMEOUT).endpoints(vec![source.endpoint.clone()]).and_then(|b| b.build()) {
        Ok(updater) => updater.check().await,
        Err(e) => Err(e),
    };
    let update = match found {
        Ok(Some(u)) => u,
        Ok(None) => {
            let upd = state(app);
            let mut g = upd.lock();
            g.last_attempt_ok = true;
            g.phase = UpdatePhase::UpToDate;
            g.notes = None;
            g.found = None;
            return false;
        }
        Err(e) => {
            log::info!("update check failed (often no internet): {e}");
            fail(OFFLINE_MESSAGE);
            return false;
        }
    };
    if !download_url_allowed(update.download_url.as_str(), &source.base) {
        log::warn!("update {} refused: download URL {} is not in the releases folder", update.version, update.download_url);
        fail(INVALID_MESSAGE);
        return false;
    }
    log::info!("update {} found; waiting for Download and install", update.version);
    let mut g = state(app).lock();
    found_version(&mut g, update.version.clone(), update.body.as_deref());
    g.found = Some(update);
    true
}

/// The bookkeeping half of a successful check, kept apart so it can be tested without an `Update`.
fn found_version(g: &mut Inner, version: String, body: Option<&str>) {
    g.last_attempt_ok = true;
    g.notes = body.map(str::trim).filter(|b| !b.is_empty()).map(str::to_string);
    g.phase = UpdatePhase::Available { version, download_error: None };
}

/// Only an update that a check has found and that is not already on its way. Marks the download
/// as started and hands back the update to download.
fn begin_download(g: &mut Inner) -> Result<Update, String> {
    if g.busy || matches!(g.phase, UpdatePhase::Downloading { .. }) {
        return Err("The update is already downloading.".into());
    }
    if matches!(g.phase, UpdatePhase::Ready { .. } | UpdatePhase::Installing { .. }) {
        return Err("The update has already downloaded. Press Restart now to install it.".into());
    }
    let update = g.found.clone().ok_or_else(|| "No update has been found. Choose Check for updates in the tray menu.".to_string())?;
    g.busy = true;
    g.phase = UpdatePhase::Downloading { version: update.version.clone(), percent: None };
    Ok(update)
}

/// Only a downloaded update, and only once: Ready becomes Installing under the same lock, so a
/// second press of Restart now cannot start a second install.
fn begin_install(g: &mut Inner) -> Result<(Update, Vec<u8>), String> {
    let UpdatePhase::Ready { version } = &g.phase else {
        return Err("No update is ready to install yet.".into());
    };
    let version = version.clone();
    let p = g.pending.as_ref().ok_or_else(|| "No update is ready to install yet.".to_string())?;
    let out = (p.update.clone(), p.bytes.clone());
    g.phase = UpdatePhase::Installing { version };
    Ok(out)
}

async fn download(app: AppHandle, mut update: Update) {
    let _guard = BusyGuard(&app);
    update.timeout = Some(DOWNLOAD_TIMEOUT);
    let version = update.version.clone();
    let mut done: u64 = 0;
    let mut shown: Option<u8> = None;
    let result = update
        .download(
            |chunk, total| {
                done += chunk as u64;
                let p = percent(done, total);
                if p != shown {
                    shown = p;
                    set_phase(&app, UpdatePhase::Downloading { version: version.clone(), percent: p });
                }
            },
            || {},
        )
        .await;
    {
        let upd = state(&app);
        let mut g = upd.lock();
        match result {
            // `download` has checked the signature and the signed version.
            Ok(bytes) => {
                log::info!("update {version} downloaded and verified");
                g.phase = UpdatePhase::Ready { version };
                g.pending = Some(Pending { update, bytes });
            }
            Err(e) => {
                log::warn!("update {version} download refused or failed: {e}");
                g.phase = UpdatePhase::Available { version, download_error: Some(DOWNLOAD_FAILED_MESSAGE.into()) };
            }
        }
    }
    // The window may have been closed while downloading: bring it back with the result.
    show_window(&app, View::Update);
}

/// Starts the background checker: about 30 seconds after start, then every 6 hours. A newer
/// version opens the update window; nothing is downloaded. A downloaded update that is waiting
/// for Restart now is shown again at the same times.
pub fn start(app: &AppHandle) {
    if !state(app).enabled {
        return;
    }
    let app = app.clone();
    std::thread::spawn(move || loop {
        std::thread::sleep(TICK);
        let (due, ready) = {
            let upd = state(&app);
            let g = upd.lock();
            (check_due(upd.started.elapsed(), g.last_attempt.map(|t| t.elapsed()), g.last_attempt_ok), matches!(g.phase, UpdatePhase::Ready { .. }))
        };
        if !due {
            continue;
        }
        if ready {
            {
                let upd = state(&app);
                let mut g = upd.lock();
                g.last_attempt = Some(Instant::now());
                g.last_attempt_ok = true;
            }
            show_window(&app, View::Update);
        } else if tauri::async_runtime::block_on(check(&app, false)) {
            show_window(&app, View::Update);
        }
    });
}

/// The tray's Check for updates: opens the window at once and checks.
pub fn check_now(app: &AppHandle) {
    let showing_progress = {
        let g = state(app).lock();
        matches!(g.phase, UpdatePhase::Downloading { .. } | UpdatePhase::Ready { .. } | UpdatePhase::Installing { .. })
    };
    if !showing_progress && state(app).enabled {
        set_phase(app, UpdatePhase::Checking);
    }
    show_window(app, View::Update);
    if showing_progress {
        return;
    }
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        check(&app, true).await;
        changed(&app);
    });
}

fn seen_file(app: &AppHandle) -> Option<PathBuf> {
    app.path().app_data_dir().ok().map(|d| d.join(SEEN_FILE))
}

/// True on the first start of a version that is not the first one installed here. A new install
/// has nothing new to show, so its version is recorded as seen.
pub fn whats_new_due(file: &Path, version: &str) -> bool {
    match std::fs::read_to_string(file) {
        Ok(seen) => seen.trim() != version,
        Err(_) => {
            mark_seen(file, version);
            false
        }
    }
}

pub fn mark_seen(file: &Path, version: &str) {
    if let Some(dir) = file.parent() {
        let _ = std::fs::create_dir_all(dir);
    }
    if let Err(e) = std::fs::write(file, version) {
        log::warn!("could not record that What's new was seen: {e}");
    }
}

/// At start: after an update, show "What's new" once (from the bundled CHANGELOG.md).
pub fn on_start(app: &AppHandle, visible: bool) {
    let Some(file) = seen_file(app) else { return };
    let version = app.package_info().version.to_string();
    // A start at login (hidden) leaves it for the next start with a window.
    if whats_new_due(&file, &version) && visible {
        mark_seen(&file, &version);
        show_window(app, View::WhatsNew);
    }
}

fn status_of(app: &AppHandle) -> UpdateStatus {
    let upd = state(app);
    let (phase, view, notes) = {
        let g = upd.lock();
        (g.phase.clone(), g.view, g.notes.clone())
    };
    let current_version = app.package_info().version.to_string();
    let highlights = notes_for(&phase, &notes).as_deref().map(changelog::highlights).unwrap_or_default();
    let whats_new = if view == View::WhatsNew { changelog::entry(changelog::CHANGELOG, &current_version) } else { None };
    UpdateStatus { current_version, phase, view, highlights, whats_new }
}

/// Only the update window may use these commands. Its capability already says so; this checks
/// again in case a capability is ever widened by mistake.
fn from_update_window(window: &Window) -> Result<(), String> {
    if window.label() == WINDOW {
        Ok(())
    } else {
        Err("Not allowed.".into())
    }
}

#[tauri::command]
pub async fn update_status(window: Window, app: AppHandle) -> Result<UpdateStatus, String> {
    from_update_window(&window)?;
    Ok(status_of(&app))
}

/// Try again after a failed check.
#[tauri::command]
pub async fn check_for_updates(window: Window, app: AppHandle) -> Result<UpdateStatus, String> {
    from_update_window(&window)?;
    check_now(&app);
    Ok(status_of(&app))
}

/// Download and install: starts downloading the update the last check found. Returns at once;
/// the window is told about progress.
#[tauri::command]
pub async fn download_update(window: Window, app: AppHandle) -> Result<UpdateStatus, String> {
    from_update_window(&window)?;
    let update = begin_download(&mut state(&app).lock())?;
    log::info!("update {} download started", update.version);
    changed(&app);
    let handle = app.clone();
    tauri::async_runtime::spawn(async move { download(handle, update).await });
    Ok(status_of(&app))
}

/// Restart now. On Windows the installer takes over and the app exits; the installer opens
/// Personal again when it is done. On macOS and Linux the files are replaced, then the app restarts.
#[tauri::command]
pub async fn install_update(window: Window, app: AppHandle) -> Result<(), String> {
    from_update_window(&window)?;
    let (update, bytes) = begin_install(&mut state(&app).lock())?;
    let version = update.version.clone();
    changed(&app);
    log::info!("installing update {version}");
    // `install` checks the signature again before it replaces anything.
    if let Err(e) = update.install(&bytes) {
        log::error!("update {version} install failed: {e}");
        set_phase(&app, UpdatePhase::Ready { version: version.clone() });
        return Err(format!("Personal {version} could not be installed. Quit Personal, open it again, then try again."));
    }
    app.restart();
}

/// Read all changes: the published changelog in the system browser.
#[tauri::command]
pub async fn open_changelog(window: Window, app: AppHandle) -> Result<(), String> {
    from_update_window(&window)?;
    app.opener().open_url(CHANGELOG_URL, None::<&str>).map_err(|e| {
        log::warn!("could not open the changelog: {e}");
        "The browser did not open. The changes are at github.com/muhammadui/personal-desktop-releases.".to_string()
    })
}

/// Later, OK and Close: hide the window until the next check.
#[tauri::command]
pub async fn close_update_window(window: Window) -> Result<(), String> {
    from_update_window(&window)?;
    window.close().map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn inner() -> Inner {
        Inner {
            phase: UpdatePhase::Idle,
            view: View::Update,
            last_attempt: None,
            last_attempt_ok: false,
            busy: false,
            found: None,
            pending: None,
            notes: None,
        }
    }

    #[test]
    fn only_release_folder_urls_are_downloaded() {
        let ok = |u: &str| download_url_allowed(u, RELEASES_BASE);
        assert!(ok("https://raw.githubusercontent.com/muhammadui/personal-desktop-releases/main/personal_0.2.0_x64-setup.exe"));
        assert!(!ok("http://raw.githubusercontent.com/muhammadui/personal-desktop-releases/main/a.exe"));
        assert!(!ok("https://raw.githubusercontent.com/someone/else/main/a.exe"));
        assert!(!ok("https://raw.githubusercontent.com/muhammadui/personal-desktop-releases/main/../../x/a.exe"));
        assert!(!ok("https://raw.githubusercontent.com.evil.example/muhammadui/personal-desktop-releases/main/a.exe"));
        assert!(!download_url_allowed("https://example.com/a.exe", ""));
        assert_eq!(ENDPOINT, format!("{RELEASES_BASE}latest.json"));
    }

    #[test]
    fn updater_config_is_locked_down() {
        let conf: serde_json::Value = serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
        let cfg: tauri_plugin_updater::Config = serde_json::from_value(conf["plugins"]["updater"].clone()).unwrap();
        let endpoints: Vec<&str> = cfg.endpoints.iter().map(|u| u.as_str()).collect();
        assert_eq!(endpoints, [ENDPOINT]);
        assert!(cfg.require_signed_version, "the signature must name the version latest.json announces");
        assert!(!cfg.allow_downgrades);
        assert!(!cfg.dangerous_insecure_transport_protocol && !cfg.dangerous_accept_invalid_certs && !cfg.dangerous_accept_invalid_hostnames);
        // Either the placeholder (updates off; the release workflow refuses to run) or a real
        // minisign public key made by `tauri signer generate`.
        if cfg.pubkey != PUBKEY_PLACEHOLDER {
            use base64::Engine;
            let key = base64::engine::general_purpose::STANDARD.decode(cfg.pubkey.trim()).expect("pubkey is base64");
            assert!(String::from_utf8(key).unwrap().starts_with("untrusted comment: minisign public key: "), "pubkey is not a minisign public key");
        }
        // Local builds need no signing key; the release workflow signs the update files itself.
        assert_eq!(conf["bundle"]["createUpdaterArtifacts"], false);
        // The site never gets the update window's rights.
        let caps: Vec<&str> = conf["app"]["security"]["capabilities"].as_array().unwrap().iter().map(|c| c.as_str().unwrap()).collect();
        assert_eq!(caps, ["site", "update"]);
        let site: serde_json::Value = serde_json::from_str(include_str!("../capabilities/site.json")).unwrap();
        // Print is the site's Export to PDF on macOS (docs/decisions.md, 2026-11-28); nothing else.
        assert_eq!(site["permissions"], serde_json::json!(["allow-notify", "allow-page-ready", "core:webview:allow-print"]));
        let update: serde_json::Value = serde_json::from_str(include_str!("../capabilities/update.json")).unwrap();
        assert_eq!(update["windows"], serde_json::json!([WINDOW]));
        assert!(update.get("remote").is_none(), "the update window's rights are for the bundled page only");
    }

    #[test]
    fn placeholder_turns_updates_off() {
        assert!(!pubkey_is_set(PUBKEY_PLACEHOLDER));
        assert!(!pubkey_is_set("  "));
        assert!(pubkey_is_set("dW50cnVzdGVkIGNvbW1lbnQ6"));
    }

    #[test]
    fn checks_after_start_then_every_six_hours() {
        assert!(!check_due(Duration::from_secs(10), None, false));
        assert!(check_due(Duration::from_secs(30), None, false));
        assert!(!check_due(Duration::from_secs(9_999), Some(Duration::from_secs(5 * 3600)), true));
        assert!(check_due(Duration::from_secs(9_999), Some(Duration::from_secs(6 * 3600)), true));
        // Offline last time: try again after 30 minutes.
        assert!(!check_due(Duration::from_secs(9_999), Some(Duration::from_secs(29 * 60)), false));
        assert!(check_due(Duration::from_secs(9_999), Some(Duration::from_secs(30 * 60)), false));
    }

    #[test]
    fn download_percent() {
        assert_eq!(percent(0, None), None);
        assert_eq!(percent(45, Some(100)), Some(45));
        assert_eq!(percent(200, Some(100)), Some(100));
        assert_eq!(percent(1, Some(0)), None);
    }

    #[test]
    fn finding_an_update_does_not_download_it() {
        let mut g = inner();
        found_version(&mut g, "0.2.0".into(), Some("\n### New\n- **Thing.** More.\n"));
        assert_eq!(g.phase, UpdatePhase::Available { version: "0.2.0".into(), download_error: None });
        assert!(!g.busy, "no download may be running after a check");
        assert!(g.pending.is_none());
        assert_eq!(notes_for(&g.phase, &g.notes).as_deref(), Some("### New\n- **Thing.** More."));
        assert_eq!(notes_for(&UpdatePhase::UpToDate, &g.notes), None);
        assert_eq!(notes_for(&UpdatePhase::Failed { message: "x".into() }, &g.notes), None);
    }

    #[test]
    fn download_needs_a_found_update() {
        let mut g = inner();
        assert!(begin_download(&mut g).is_err());
        // Announced, but the update itself is gone.
        found_version(&mut g, "0.2.0".into(), None);
        assert!(begin_download(&mut g).is_err());
        assert!(!g.busy);
        g.phase = UpdatePhase::Ready { version: "0.2.0".into() };
        assert!(begin_download(&mut g).err().is_some_and(|e| e.contains("Restart now")));
    }

    #[test]
    fn install_needs_a_downloaded_update() {
        let mut g = inner();
        assert!(begin_install(&mut g).is_err());
        // Ready but nothing held in memory (cannot happen today): still refused, phase unchanged.
        g.phase = UpdatePhase::Ready { version: "0.2.0".into() };
        assert!(begin_install(&mut g).is_err());
        assert_eq!(g.phase, UpdatePhase::Ready { version: "0.2.0".into() });
        g.phase = UpdatePhase::Installing { version: "0.2.0".into() };
        assert!(begin_install(&mut g).is_err(), "a second Restart now must not install again");
    }

    #[test]
    fn whats_new_once_after_an_update() {
        let dir = std::env::temp_dir().join(format!("personal-whats-new-{}", std::process::id()));
        let file = dir.join(SEEN_FILE);
        let _ = std::fs::remove_dir_all(&dir);
        // A new install has nothing new to show.
        assert!(!whats_new_due(&file, "0.1.0"));
        assert!(!whats_new_due(&file, "0.1.0"));
        // The next version is shown once.
        assert!(whats_new_due(&file, "0.2.0"));
        mark_seen(&file, "0.2.0");
        assert!(!whats_new_due(&file, "0.2.0"));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn status_json_matches_the_update_page() {
        let phase = serde_json::to_value(UpdatePhase::Available { version: "0.2.0".into(), download_error: None }).unwrap();
        assert_eq!(phase, serde_json::json!({ "kind": "available", "version": "0.2.0", "downloadError": null }));
        assert_eq!(serde_json::to_value(View::WhatsNew).unwrap(), "whatsNew");
        let page = include_str!("../../fallback/update.js");
        for kind in ["checking", "upToDate", "available", "downloading", "ready", "installing", "failed"] {
            assert!(page.contains(&format!("\"{kind}\"")), "update.js does not handle {kind}");
        }
        for cmd in ["update_status", "check_for_updates", "download_update", "install_update", "open_changelog", "close_update_window"] {
            assert!(page.contains(&format!("\"{cmd}\"")), "update.js does not call {cmd}");
        }
    }
}
