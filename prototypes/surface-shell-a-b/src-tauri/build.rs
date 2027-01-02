fn main() {
    #[cfg(target_os = "macos")]
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("macos") {
        println!("cargo:rerun-if-changed=src/lesson_share.m");
        cc::Build::new().file("src/lesson_share.m").flag("-fobjc-arc").compile("lesson_share");
        println!("cargo:rerun-if-changed=src/ai_keychain.m");
        println!("cargo:rerun-if-changed=src/site_keychain.m");
        println!("cargo:rustc-link-lib=framework=Security");
        println!("cargo:rerun-if-changed=src/macos_termination.m");
        println!("cargo:rerun-if-changed=src/chat_dictation.m");
        println!("cargo:rerun-if-changed=src/canvas_snapshot.m");
        println!("cargo:rustc-link-lib=framework=WebKit");
        println!("cargo:rerun-if-changed=src/room_displays.m");
        println!("cargo:rerun-if-changed=src/room_displays.h");
        println!("cargo:rerun-if-changed=src/room_display_choice.m");
        println!("cargo:rerun-if-changed=src/room_board.m");
        println!("cargo:rustc-link-lib=framework=ColorSync");
        println!("cargo:rustc-link-lib=framework=IOKit");
        cc::Build::new().files(["src/site_keychain.m", "src/ai_keychain.m", "src/room_displays.m", "src/room_display_choice.m", "src/room_board.m"]).flag("-fobjc-arc").compile("room_displays");
        cc::Build::new().file("src/macos_termination.m").flag("-fobjc-arc").compile("macos_termination");
        cc::Build::new().files(["src/chat_dictation.m", "src/canvas_snapshot.m"]).flag("-fobjc-arc").compile("chat_dictation");
    }
    tauri_build::try_build(
        tauri_build::Attributes::new().app_manifest(
            tauri_build::AppManifest::new()
                .commands(&[
                    "manage_ai_connection",
                    "read_approved_app",
                    "capture_teacher_canvas",
                    "desktop_update_overview",
                    "request_desktop_update_check",
                    "print_desktop_webview",
                    "save_chat_audio",
                    "restore_pan_cursor",
                    "archive_backup", "manage_archives",
                    "save_lesson_package",
                    "share_lesson_package",
                    "next_opened_lesson",
                    "inspect_opened_lesson",
                    "release_opened_lesson",
                    "open_external_web_url",
                    "open_feedback_email",
                    "room_display_inventory",
                    "room_display_transition",
                    "open_room_canvas",
                    "close_room_canvas",
                    "confirm_desktop_persistence",
                    "set_ui_language",
                    "set_interface_zoom",
                ]),
        ),
    )
    .expect("Tafelraum-Buildkonfiguration ist ungültig");
}
