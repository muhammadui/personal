//! Debug builds only: with `PERSONAL_DESKTOP_PROBE=1`, log what the page can see every 5 seconds
//! (service worker, caches, IndexedDB, session, bridge). Used to check offline use and session
//! persistence inside the platform webview. Logs go to the app's log folder.

use std::time::Duration;

use tauri::{AppHandle, Manager};

const COLLECT: &str = r#"(function () {
  var p = { href: location.href, online: navigator.onLine, visibility: document.visibilityState,
    bridge: typeof window.personalDesktop, internals: typeof window.__TAURI_INTERNALS__,
    notification: typeof Notification, sw: "serviceWorker" in navigator };
  var jobs = [];
  if (p.sw) {
    p.controlled = !!navigator.serviceWorker.controller;
    jobs.push(navigator.serviceWorker.getRegistration().then(function (r) { p.swScope = r ? r.scope : null; p.swActive = !!(r && r.active); }));
  }
  if (window.caches) jobs.push(caches.keys().then(function (k) { p.caches = k; }));
  if (window.__quick) p.quick = window.__quick;
  p.quickAddOpen = !!document.querySelector("textarea");
  if (location.protocol === "tauri:") { p.siteUrl = window.personalSiteUrl; p.text = document.body.innerText.replace(/\s+/g, " ").slice(0, 200); }
  if (indexedDB.databases) jobs.push(indexedDB.databases().then(function (d) {
    p.idb = d.map(function (x) { return x.name; });
    var name = p.idb.filter(function (n) { return n.indexOf("personal-") === 0; })[0];
    if (!name) return;
    return new Promise(function (resolve) {
      var req = indexedDB.open(name);
      req.onerror = function () { resolve(); };
      req.onsuccess = function () {
        var db = req.result;
        try {
          var all = db.transaction("tasks").objectStore("tasks").getAll();
          all.onsuccess = function () { p.tasks = all.result.map(function (t) { return t.title; }); db.close(); resolve(); };
          all.onerror = function () { db.close(); resolve(); };
        } catch (e) { p.taskErr = String(e); db.close(); resolve(); }
      };
    });
  }));
  if (navigator.storage && navigator.storage.persisted) jobs.push(navigator.storage.persisted().then(function (v) { p.persisted = v; }));
  if (location.protocol.indexOf("http") === 0) jobs.push(fetch("/api/auth/get-session", { credentials: "include" })
    .then(function (r) { p.sessionStatus = r.status; return r.text(); })
    .then(function (t) { p.signedIn = t.indexOf("\"user\"") >= 0; })
    .catch(function (e) { p.sessionError = String(e); }));
  Promise.all(jobs.map(function (j) { return j.catch(function (e) { p.err = String(e); }); }))
    .then(function () { window.__personalProbe = JSON.stringify(p); });
})();"#;

const UPDATE_COLLECT: &str = r##"JSON.stringify({ title: document.getElementById("title").textContent,
  subtitle: document.getElementById("subtitle").textContent,
  body: document.getElementById("body").innerText.replace(/\s+/g, " ").slice(0, 600),
  error: document.getElementById("error").hidden ? null : document.getElementById("error").textContent,
  buttons: Array.prototype.map.call(document.querySelectorAll("#actions button"), function (b) { return b.textContent; }),
  dark: matchMedia("(prefers-color-scheme: dark)").matches })"##;

pub fn start(app: &AppHandle) {
    if std::env::var("PERSONAL_DESKTOP_PROBE").ok().as_deref() != Some("1") {
        return;
    }
    // PERSONAL_DESKTOP_PROBE_LOGIN=on|off: the same calls the tray's "Open at login" item makes.
    if let Ok(mode) = std::env::var("PERSONAL_DESKTOP_PROBE_LOGIN") {
        use tauri_plugin_autostart::ManagerExt;
        let auto = app.autolaunch();
        let result = if mode == "on" { auto.enable() } else { auto.disable() };
        log::info!("probe: open at login {mode}: {result:?}; enabled now = {:?}", auto.is_enabled());
    }
    let app = app.clone();
    std::thread::spawn(move || loop {
        std::thread::sleep(Duration::from_secs(5));
        if let Some(w) = app.get_webview_window("main") {
            // PERSONAL_DESKTOP_PROBE_SCRIPT: a file whose script runs once in the page, then is removed.
            if let Ok(path) = std::env::var("PERSONAL_DESKTOP_PROBE_SCRIPT") {
                if let Ok(js) = std::fs::read_to_string(&path) {
                    let _ = std::fs::remove_file(&path);
                    log::info!("probe: running {path}");
                    let _ = w.eval(js);
                }
            }
            let _ = w.eval_with_callback("window.__personalProbe || null", |r| log::info!("probe: {r}"));
            let _ = w.eval(COLLECT);
        }
        // The update window (updater.rs): log what it shows. PERSONAL_DESKTOP_PROBE_UPDATE_SCRIPT:
        // a file whose script runs once in that window (to press its buttons), then is removed.
        if let Some(w) = app.get_webview_window(crate::updater::WINDOW) {
            if let Ok(path) = std::env::var("PERSONAL_DESKTOP_PROBE_UPDATE_SCRIPT") {
                if let Ok(js) = std::fs::read_to_string(&path) {
                    let _ = std::fs::remove_file(&path);
                    log::info!("probe: running {path} in the update window");
                    let _ = w.eval(js);
                }
            }
            let _ = w.eval_with_callback(UPDATE_COLLECT, |r| log::info!("probe update window: {r}"));
        }
    });
}
