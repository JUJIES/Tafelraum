fn main() {
    #[cfg(target_os = "macos")]
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("macos") {
        println!("cargo:rerun-if-changed=src/macos_termination.m");
        cc::Build::new().file("src/macos_termination.m").flag("-fobjc-arc").compile("macos_termination");
    }
    tauri_build::try_build(
        tauri_build::Attributes::new().app_manifest(
            tauri_build::AppManifest::new()
                .commands(&[
                    "desktop_update_overview",
                    "request_desktop_update_check",
                    "print_desktop_webview",
                    "open_external_web_url",
                    "open_room_canvas",
                    "close_room_canvas",
                    "confirm_desktop_persistence",
                    "set_ui_language",
                ]),
        ),
    )
    .expect("Tafelraum-Buildkonfiguration ist ungültig");
}
