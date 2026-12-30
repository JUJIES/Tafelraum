// The shared app contains only a digest. No path, URL or code comes from a lesson.
use super::DesktopRelease;
use sha2::{Digest, Sha256};
use std::io::Read;
use std::path::Path;
use tauri::{Manager, WebviewWindow};

const PIN: &str = include_str!("../approved-app.sha256");
const LIMIT: u64 = 8192;

fn digest(bytes: &[u8]) -> String {
    Sha256::digest(bytes)
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect()
}

fn approved(root: &Path, pin: &str) -> Option<serde_json::Value> {
    let path = root.join("embedded-app.json");
    if path.canonicalize().ok()? != path || !path.symlink_metadata().ok()?.is_file() {
        return None;
    }
    let file = std::fs::File::open(path).ok()?;
    let metadata = file.metadata().ok()?;
    if !metadata.is_file() || metadata.len() > LIMIT {
        return None;
    }
    let mut bytes = Vec::new();
    file.take(LIMIT + 1).read_to_end(&mut bytes).ok()?;
    if bytes.len() as u64 > LIMIT || digest(&bytes) != pin.trim() {
        return None;
    }
    serde_json::from_slice(&bytes).ok()
}

fn eligible(release: &DesktopRelease, label: &str) -> bool {
    release.official_public_mac() && label == "main"
}

#[tauri::command]
pub(super) fn read_approved_app(window: WebviewWindow) -> Option<serde_json::Value> {
    let release = window.state::<DesktopRelease>();
    if cfg!(debug_assertions)
        || !eligible(&release, window.label())
        || !super::teacher_ai::teacher_origin(&window, release.port)
    {
        return None;
    }
    approved(&window.path().app_data_dir().ok()?, PIN)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_the_official_mac_teacher_can_read_the_registration() {
        for (channel, port, updates_enabled, label) in [
            ("public", 49318, true, "main"),
            ("public", 49318, true, "room-canvas"),
            ("manual", 49318, false, "main"),
            ("colleagues", 49317, true, "main"),
            ("public", 49317, true, "main"),
            ("public", 49318, false, "main"),
        ] {
            let release = DesktopRelease {
                channel,
                port,
                updates_enabled,
            };
            assert_eq!(
                eligible(&release, label),
                cfg!(all(target_os = "macos", target_arch = "aarch64"))
                    && channel == "public"
                    && port == 49318
                    && updates_enabled
                    && label == "main"
            );
        }
    }

    #[cfg(unix)]
    #[test]
    fn only_exact_reviewed_bytes_in_the_profile_are_loaded() {
        use std::{env, fs, os::unix::fs::symlink};
        let root = env::temp_dir()
            .canonicalize()
            .unwrap()
            .join(format!("tafelraum-registration-{}", std::process::id()));
        fs::create_dir(&root).unwrap();
        let file = root.join("embedded-app.json");
        let bytes = br#"{"id":"test"}"#;
        let pin = digest(bytes);
        assert!(approved(&root, &pin).is_none());
        fs::write(&file, bytes).unwrap();
        assert_eq!(approved(&root, &pin).unwrap()["id"], "test");
        assert!(approved(&root, PIN).is_none());
        fs::write(&file, b"{}").unwrap();
        assert!(approved(&root, &pin).is_none());
        fs::remove_file(&file).unwrap();
        fs::write(root.join("other"), bytes).unwrap();
        symlink(root.join("other"), &file).unwrap();
        assert!(approved(&root, &pin).is_none());
        fs::remove_dir_all(root).unwrap();
    }
}
