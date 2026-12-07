//! Personal desktop shell (Tauri 2).
//!
//! The window shows the live web app, so the desktop app gets every web deploy straight away
//! and keeps its data the same way the browser does: in the platform webview's own storage
//! (IndexedDB, the service worker cache and the session cookie), kept per app identifier.
//! The shell adds what a browser tab cannot: a tray icon, global quick-add and quick-note shortcuts, opening
//! at login, native notifications and closing to the tray so reminders keep firing, and it
//! updates itself (updater.rs).
//! See docs/desktop.md and docs/desktop-releasing.md.

mod changelog;
#[cfg(debug_assertions)]
mod probe;
mod site;
mod updater;

use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Arc;
use std::time::Duration;

use serde::Deserialize;
use tauri::menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::webview::NewWindowResponse;
use tauri::{AppHandle, Manager, RunEvent, Url, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent};
use tauri_plugin_autostart::{MacosLauncher, ManagerExt as _};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutState};
use tauri_plugin_notification::NotificationExt;
use tauri_plugin_opener::OpenerExt;

use site::{bridge_script, classify, is_site, site_url, Nav, NEW_NOTE_SCRIPT, QUICK_ADD_SCRIPT};

const MAIN: &str = "main";
/// Passed by the login item, so the app starts in the tray instead of opening a window.
const HIDDEN_ARG: &str = "--hidden";
/// Quick add from anywhere. "CommandOrControl" is Cmd on macOS and Ctrl elsewhere.
pub const QUICK_ADD_SHORTCUT: &str = "CommandOrControl+Shift+Space";
/// Quick note (R0-6) from anywhere: a blank note, ready to type. The same keys work inside the
/// web app (apps/app/src/ui/shell/shortcut-keys.ts).
pub const NEW_NOTE_SHORTCUT: &str = "CommandOrControl+Alt+N";
/// How long the site may take to load before the offline page is shown instead. A page served
/// by the service worker loads in well under a second; only a first visit needs the network.
const LOAD_TIMEOUT: Duration = Duration::from_secs(20);

/// Tracks the current site load so the offline page can step in when it never finishes.
#[derive(Default)]
struct LoadState {
    generation: AtomicU64,
    ready: AtomicBool,
}

fn fallback_url() -> Url {
    // Bundled pages are served from tauri://localhost (macOS, Linux) or http://tauri.localhost
    // (Windows, the default `useHttpsScheme: false`).
    let raw = if cfg!(windows) { "http://tauri.localhost/index.html" } else { "tauri://localhost/index.html" };
    Url::parse(raw).expect("valid URL")
}

fn main_window(app: &AppHandle) -> Option<WebviewWindow> {
    app.get_webview_window(MAIN)
}

fn show_main(app: &AppHandle) {
    if let Some(w) = main_window(app) {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
    }
}

/// Shows the window and runs `script` in the site (never in the offline page).
fn show_and_dispatch(app: &AppHandle, script: &str) {
    show_main(app);
    if let Some(w) = main_window(app) {
        let on_site = w.url().map(|u| is_site(&u, &site_url())).unwrap_or(false);
        if on_site {
            let _ = w.eval(script);
        }
    }
}

fn open_quick_add(app: &AppHandle) {
    show_and_dispatch(app, QUICK_ADD_SCRIPT);
}

fn open_new_note(app: &AppHandle) {
    show_and_dispatch(app, NEW_NOTE_SCRIPT);
}

#[derive(Debug, Deserialize)]
struct NotifyInput {
    title: String,
    body: Option<String>,
    /// The web app's notification tag (reminder occurrence id). Kept for the future; desktop
    /// notifications have no replace-by-tag, and the web app already shows each one once.
    #[allow(dead_code)]
    tag: Option<String>,
    #[allow(dead_code)]
    url: Option<String>,
}

fn clip(s: &str, max: usize) -> String {
    s.chars().take(max).collect()
}

/// Shows a native notification for the site (reminders). Only the site can call it
/// (capabilities/site.json).
#[tauri::command]
fn notify(app: AppHandle, input: NotifyInput) -> Result<(), String> {
    let title = clip(input.title.trim(), 200);
    if title.is_empty() {
        return Err("A notification needs a title.".into());
    }
    let mut builder = app.notification().builder().title(title);
    if let Some(body) = input.body.as_deref().map(str::trim).filter(|b| !b.is_empty()) {
        builder = builder.body(clip(body, 1000));
    }
    builder.show().map_err(|e| {
        log::warn!("notification failed: {e}");
        "The notification could not be shown.".to_string()
    })
}

/// The site calls this when a page has loaded (from the network or the service worker cache).
#[tauri::command]
fn page_ready(state: tauri::State<'_, Arc<LoadState>>) {
    log::info!("site reported ready");
    state.ready.store(true, Ordering::SeqCst);
}

fn build_main_window(app: &AppHandle, visible: bool) -> tauri::Result<WebviewWindow> {
    let site = site_url();
    let nav_app = app.clone();
    let nav_site = site.clone();
    let new_app = app.clone();
    let new_site = site.clone();
    WebviewWindowBuilder::new(app, MAIN, WebviewUrl::External(site.clone()))
        .title("Personal")
        .inner_size(1200.0, 800.0)
        .min_inner_size(380.0, 520.0)
        .visible(visible)
        .initialization_script(bridge_script(&site))
        .on_navigation(move |url| match classify(url, &nav_site) {
            Nav::Allow => {
                if is_site(url, &nav_site) {
                    watch_load(&nav_app);
                }
                true
            }
            Nav::OpenExternally => {
                if let Err(e) = nav_app.opener().open_url(url.as_str(), None::<&str>) {
                    log::warn!("could not open {url} in the browser: {e}");
                }
                false
            }
            Nav::Block => {
                log::warn!("blocked navigation to {url}");
                false
            }
        })
        // window.open and target="_blank": site links stay in the window, others go to the browser.
        .on_new_window(move |url, _features| {
            match classify(&url, &new_site) {
                Nav::Allow if is_site(&url, &new_site) => {
                    if let Some(w) = main_window(&new_app) {
                        let _ = w.navigate(url);
                    }
                }
                Nav::Allow | Nav::OpenExternally => {
                    if let Err(e) = new_app.opener().open_url(url.as_str(), None::<&str>) {
                        log::warn!("could not open {url} in the browser: {e}");
                    }
                }
                Nav::Block => log::warn!("blocked new window for {url}"),
            }
            NewWindowResponse::Deny
        })
        .on_page_load(|_window, payload| {
            log::debug!("page load {:?}: {}", payload.event(), payload.url());
        })
        .build()
}

/// Starts (or restarts) the load watchdog: if the site has not reported in by LOAD_TIMEOUT,
/// show the offline page. A failed load (no network, nothing cached) fires no page-load event
/// in WKWebView, so the watchdog starts when navigation begins, not when the page commits.
fn watch_load(app: &AppHandle) {
    let state = app.state::<Arc<LoadState>>().inner().clone();
    let generation = state.generation.fetch_add(1, Ordering::SeqCst) + 1;
    state.ready.store(false, Ordering::SeqCst);
    let app = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(LOAD_TIMEOUT);
        if state.generation.load(Ordering::SeqCst) != generation || state.ready.load(Ordering::SeqCst) {
            return;
        }
        log::info!("site did not load within {LOAD_TIMEOUT:?}; showing the offline page");
        if let Some(w) = main_window(&app) {
            let _ = w.navigate(fallback_url());
        }
    });
}

fn build_tray(app: &AppHandle) -> tauri::Result<()> {
    let open = MenuItem::with_id(app, "open", "Open Personal", true, None::<&str>)?;
    let quick_add = MenuItem::with_id(app, "quick-add", "Quick add", true, Some(QUICK_ADD_SHORTCUT))?;
    let new_note = MenuItem::with_id(app, "new-note", "New note", true, Some(NEW_NOTE_SHORTCUT))?;
    let at_login_on = app.autolaunch().is_enabled().unwrap_or(false);
    let at_login = CheckMenuItem::with_id(app, "at-login", "Open at login", true, at_login_on, None::<&str>)?;
    let check_updates = MenuItem::with_id(app, "check-updates", "Check for updates…", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Quit Personal", true, None::<&str>)?;
    let menu = Menu::with_items(
        app,
        &[
            &open,
            &quick_add,
            &new_note,
            &PredefinedMenuItem::separator(app)?,
            &at_login,
            &check_updates,
            &PredefinedMenuItem::separator(app)?,
            &quit,
        ],
    )?;
    let at_login_item = at_login.clone();
    let mut tray = TrayIconBuilder::with_id("tray")
        .tooltip("Personal")
        .menu(&menu)
        // macOS convention: a click opens the menu. Windows and Linux: a click opens the window.
        .show_menu_on_left_click(cfg!(target_os = "macos"))
        .on_menu_event(move |app, event| match event.id().as_ref() {
            "open" => show_main(app),
            "quick-add" => open_quick_add(app),
            "new-note" => open_new_note(app),
            "at-login" => {
                let auto = app.autolaunch();
                let want = !auto.is_enabled().unwrap_or(false);
                let result = if want { auto.enable() } else { auto.disable() };
                if let Err(e) = result {
                    log::warn!("could not change open at login: {e}");
                }
                let _ = at_login_item.set_checked(auto.is_enabled().unwrap_or(false));
            }
            "check-updates" => updater::check_now(app),
            "quit" => app.exit(0),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = event {
                if !cfg!(target_os = "macos") {
                    show_main(tray.app_handle());
                }
            }
        });
    if let Some(icon) = app.default_window_icon() {
        tray = tray.icon(icon.clone());
    }
    tray.build(app)?;
    Ok(())
}

pub fn run() {
    let shortcut: Shortcut = QUICK_ADD_SHORTCUT.parse().expect("valid shortcut");
    let note_shortcut: Shortcut = NEW_NOTE_SHORTCUT.parse().expect("valid shortcut");
    let app = tauri::Builder::default()
        // Must be first: a second launch focuses the running app instead of opening another.
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| show_main(app)))
        .plugin(tauri_plugin_log::Builder::new().level(log::LevelFilter::Info).build())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_notification::init())
        // Used only by updater.rs, from Rust. No page has updater plugin permissions.
        .plugin(tauri_plugin_updater::Builder::new().build())
        // Off until the person turns it on in the tray menu. The login item starts the app hidden.
        .plugin(tauri_plugin_autostart::init(MacosLauncher::LaunchAgent, Some(vec![HIDDEN_ARG])))
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(move |app, sc, event| {
                    if event.state() != ShortcutState::Pressed {
                        return;
                    }
                    if sc == &shortcut {
                        open_quick_add(app);
                    } else if sc == &note_shortcut {
                        open_new_note(app);
                    }
                })
                .build(),
        )
        .manage(Arc::new(LoadState::default()))
        .invoke_handler(tauri::generate_handler![
            notify,
            page_ready,
            updater::update_status,
            updater::check_for_updates,
            updater::download_update,
            updater::install_update,
            updater::open_changelog,
            updater::close_update_window
        ])
        .setup(move |app| {
            let handle = app.handle().clone();
            let hidden = std::env::args().any(|a| a == HIDDEN_ARG);
            build_main_window(&handle, !hidden)?;
            watch_load(&handle);
            build_tray(&handle)?;
            handle.manage(updater::UpdaterState::new(&handle));
            updater::start(&handle);
            updater::on_start(&handle, !hidden);
            #[cfg(debug_assertions)]
            probe::start(&handle);
            // Another app may own a shortcut; the rest of the app works without it.
            if let Err(e) = handle.global_shortcut().register(shortcut) {
                log::warn!("could not register {QUICK_ADD_SHORTCUT}: {e}");
            }
            if let Err(e) = handle.global_shortcut().register(note_shortcut) {
                log::warn!("could not register {NEW_NOTE_SHORTCUT}: {e}");
            }
            Ok(())
        })
        .on_window_event(|window, event| {
            // Closing the window keeps the app in the tray, so reminders still fire.
            if let WindowEvent::CloseRequested { api, .. } = event {
                if window.label() == MAIN {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
        })
        .build(tauri::generate_context!())
        .expect("error while building Personal");

    app.run(|app, event| {
        // macOS: clicking the Dock icon brings the hidden window back.
        #[cfg(target_os = "macos")]
        if let RunEvent::Reopen { .. } = event {
            show_main(app);
        }
        let _ = (app, &event);
    });
}
