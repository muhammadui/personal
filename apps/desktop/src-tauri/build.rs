fn main() {
    // App commands get their own permissions (allow-notify, ...) so the site can reach only the
    // commands its capability names (capabilities/site.json), and the update commands only the
    // bundled update window (capabilities/update.json).
    tauri_build::try_build(
        tauri_build::Attributes::new()
            .app_manifest(tauri_build::AppManifest::new().commands(&[
                "notify",
                "page_ready",
                "update_status",
                "check_for_updates",
                "download_update",
                "install_update",
                "open_changelog",
                "close_update_window",
            ])),
    )
    .expect("failed to run tauri-build");
}
