fn main() {
    // App commands get their own permissions (allow-notify, ...) so the site can reach only the
    // commands its capability names (capabilities/site.json).
    tauri_build::try_build(
        tauri_build::Attributes::new()
            .app_manifest(tauri_build::AppManifest::new().commands(&["notify", "page_ready"])),
    )
    .expect("failed to run tauri-build");
}
