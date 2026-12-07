//! Which site the window shows, and where the window may go.
//!
//! The window loads the live web app (`SITE_URL`). Pages from that origin are the app; the
//! bundled offline page (`fallback/index.html`) is shown only when the site cannot be reached
//! and nothing is cached. Any other link opens in the system browser, so a remote page that is
//! not ours never runs inside the shell (where it could reach the shell's commands).

use url::Url;

/// The production site. A build can point somewhere else for local testing with
/// `PERSONAL_SITE_URL=http://localhost:4173/` (see docs/desktop.md).
pub const DEFAULT_SITE_URL: &str = "https://notes.muhammadbniu.com/";

pub fn site_url() -> Url {
    let raw = option_env!("PERSONAL_SITE_URL").unwrap_or(DEFAULT_SITE_URL);
    Url::parse(raw).expect("PERSONAL_SITE_URL must be an absolute URL")
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Nav {
    /// The app itself, or the bundled offline page: load it in the window.
    Allow,
    /// An ordinary web or mail link: open it in the system browser instead.
    OpenExternally,
    /// Anything else (file:, javascript:, custom schemes): ignore it.
    Block,
}

pub fn is_site(url: &Url, site: &Url) -> bool {
    url.origin() == site.origin()
}

/// The bundled pages: `tauri://localhost` on macOS and Linux, `http(s)://tauri.localhost` on Windows.
pub fn is_bundled(url: &Url) -> bool {
    match url.scheme() {
        "tauri" => url.host_str() == Some("localhost"),
        "http" | "https" => url.host_str() == Some("tauri.localhost"),
        _ => false,
    }
}

pub fn classify(url: &Url, site: &Url) -> Nav {
    if is_site(url, site) || is_bundled(url) || url.as_str() == "about:blank" {
        return Nav::Allow;
    }
    match url.scheme() {
        "https" | "http" | "mailto" => Nav::OpenExternally,
        _ => Nav::Block,
    }
}

/// Runs at the start of every page in the main window, before the page's own scripts.
///
/// On the site it defines `window.personalDesktop` (the hook the web app uses to show native
/// notifications) and reports when the page has loaded. On the bundled offline page it only
/// tells the page which address to retry.
pub fn bridge_script(site: &Url) -> String {
    let origin = serde_json::to_string(&site.origin().ascii_serialization()).expect("string");
    let href = serde_json::to_string(site.as_str()).expect("string");
    let platform = serde_json::to_string(std::env::consts::OS).expect("string");
    let version = serde_json::to_string(env!("CARGO_PKG_VERSION")).expect("string");
    format!(
        r#"(function () {{
  var SITE_ORIGIN = {origin};
  var SITE_URL = {href};
  function invoke(cmd, args) {{
    var t = window.__TAURI_INTERNALS__;
    return t ? t.invoke(cmd, args || {{}}) : Promise.reject(new Error("Desktop bridge not ready"));
  }}
  if (location.origin === SITE_ORIGIN) {{
    Object.defineProperty(window, "personalDesktop", {{
      value: Object.freeze({{
        platform: {platform},
        version: {version},
        notify: function (n) {{
          return invoke("notify", {{ input: {{ title: String(n.title || ""), body: n.body == null ? null : String(n.body), tag: n.tag == null ? null : String(n.tag), url: n.url == null ? null : String(n.url) }} }});
        }}
      }}),
      configurable: false,
      writable: false
    }});
    var ready = function () {{ invoke("page_ready").catch(function () {{}}); }};
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", ready);
    else ready();
  }} else if (location.protocol === "tauri:" || location.hostname === "tauri.localhost") {{
    window.personalSiteUrl = SITE_URL;
  }}
}})();"#
    )
}

/// Opens the web app's quick-add sheet. The app listens for this event in
/// apps/app/src/ui/shell/events.ts (`emitUi({ type: "quick-add" })`).
pub const QUICK_ADD_SCRIPT: &str =
    r#"window.dispatchEvent(new CustomEvent("personal:ui", { detail: { type: "quick-add" } }));"#;

/// Opens a blank note in the web app, ready to type (Quick note, R0-6). The app listens for this
/// event in apps/app/src/ui/shell/keyboard-host.tsx (`onUi`, `{ type: "new-note" }`).
pub const NEW_NOTE_SCRIPT: &str =
    r#"window.dispatchEvent(new CustomEvent("personal:ui", { detail: { type: "new-note" } }));"#;

#[cfg(test)]
mod tests {
    use super::*;

    fn u(s: &str) -> Url {
        Url::parse(s).unwrap()
    }

    #[test]
    fn default_site_is_production() {
        assert_eq!(DEFAULT_SITE_URL, "https://notes.muhammadbniu.com/");
    }

    #[test]
    fn site_and_bundled_pages_load_in_the_window() {
        let site = u("https://notes.muhammadbniu.com/");
        assert_eq!(classify(&u("https://notes.muhammadbniu.com/notes/0190"), &site), Nav::Allow);
        assert_eq!(classify(&u("tauri://localhost/index.html"), &site), Nav::Allow);
        assert_eq!(classify(&u("http://tauri.localhost/index.html"), &site), Nav::Allow);
        assert_eq!(classify(&u("about:blank"), &site), Nav::Allow);
    }

    #[test]
    fn other_sites_open_in_the_browser() {
        let site = u("https://notes.muhammadbniu.com/");
        assert_eq!(classify(&u("https://example.com/"), &site), Nav::OpenExternally);
        // Same host, other scheme or port, is another origin.
        assert_eq!(classify(&u("http://notes.muhammadbniu.com/"), &site), Nav::OpenExternally);
        assert_eq!(classify(&u("https://notes.muhammadbniu.com:8443/"), &site), Nav::OpenExternally);
        // Look-alike hosts.
        assert_eq!(classify(&u("https://notes.muhammadbniu.com.evil.example/"), &site), Nav::OpenExternally);
        assert_eq!(classify(&u("https://evil.example/?https://notes.muhammadbniu.com/"), &site), Nav::OpenExternally);
        assert_eq!(classify(&u("mailto:someone@example.com"), &site), Nav::OpenExternally);
    }

    #[test]
    fn other_schemes_are_blocked() {
        let site = u("https://notes.muhammadbniu.com/");
        assert_eq!(classify(&u("file:///etc/passwd"), &site), Nav::Block);
        assert_eq!(classify(&u("javascript:alert(1)"), &site), Nav::Block);
        assert_eq!(classify(&u("tauri://evil/index.html"), &site), Nav::Block);
    }

    #[test]
    fn bridge_only_acts_on_the_site_and_the_offline_page() {
        let s = bridge_script(&u("https://notes.muhammadbniu.com/"));
        assert!(s.contains(r#"var SITE_ORIGIN = "https://notes.muhammadbniu.com";"#));
        assert!(s.contains(r#"var SITE_URL = "https://notes.muhammadbniu.com/";"#));
        assert!(s.contains("location.origin === SITE_ORIGIN"));
    }

    #[test]
    fn quick_add_matches_the_web_app_event() {
        assert!(QUICK_ADD_SCRIPT.contains(r#""personal:ui""#));
        assert!(QUICK_ADD_SCRIPT.contains(r#"type: "quick-add""#));
    }

    #[test]
    fn new_note_matches_the_web_app_event() {
        assert!(NEW_NOTE_SCRIPT.contains(r#""personal:ui""#));
        assert!(NEW_NOTE_SCRIPT.contains(r#"type: "new-note""#));
    }
}
