use std::fs::{self, File};
use tauri_plugin_dialog::DialogExt;

fn export_source(
    label: &str,
    ticket: &str,
    name: &str,
) -> Result<(std::path::PathBuf, File), String> {
    if label != "main"
        || name.contains('\0')
        || ticket.len() != 36
        || !ticket.bytes().all(|b| b.is_ascii_hexdigit() || b == b'-')
        || !(name.ends_with(".tafelraum") || name.ends_with(".zip"))
        || name.contains(['/', '\\', ':'])
    {
        return Err("Invalid lesson export".into());
    }
    let dir = std::env::temp_dir().join(format!(".tafelraum-transfer-{ticket}"));
    let file = dir.join(if name.ends_with(".zip") {
        "selection.zip"
    } else {
        "lesson.tafelraum"
    });
    if !fs::symlink_metadata(&dir).is_ok_and(|m| m.is_dir())
        || !fs::symlink_metadata(&file).is_ok_and(|m| m.is_file())
    {
        return Err("Export unavailable".into());
    }
    let source = File::open(file).map_err(|_| "Export unavailable".to_string())?;
    Ok((dir, source))
}

// The sidecar prepares a random, private ticket. The webview never supplies
// a source or destination path. A cancelled save leaves the ticket intact.
#[tauri::command]
pub async fn save_lesson_package(
    window: tauri::WebviewWindow,
    ticket: String,
    name: String,
) -> Result<bool, String> {
    tauri::async_runtime::spawn_blocking(move || {
        // Keep a handle while the system picker is open, including beyond ticket expiry.
        let (_, source) = export_source(window.label(), &ticket, &name)?;
        let extension = if name.ends_with(".zip") {
            "zip"
        } else {
            "tafelraum"
        };
        let Some(chosen) = window
            .dialog()
            .file()
            .set_parent(&window)
            .add_filter("Tafelraum", &[extension])
            .set_file_name(name)
            .blocking_save_file()
        else {
            return Ok(false);
        };
        let path = chosen.into_path().map_err(|e| e.to_string())?;
        if path.extension().and_then(|s| s.to_str()) != Some(extension) {
            return Err(format!("Expected .{extension}"));
        }
        publish(source, &path)?;
        Ok(true)
    })
    .await
    .map_err(|e| e.to_string())?
}

// A failed or interrupted copy can never appear as a finished lesson.
fn publish(mut source: impl std::io::Read, path: &std::path::Path) -> Result<(), String> {
    let dir = path.parent().ok_or("Invalid destination")?;
    let mut pending = tempfile::Builder::new()
        .prefix(".tafelraum-")
        .suffix(".part")
        .tempfile_in(dir)
        .map_err(|e| e.to_string())?;
    std::io::copy(&mut source, &mut pending)
        .and_then(|_| pending.as_file().sync_all())
        .map_err(|e| e.to_string())?;
    pending.persist_noclobber(path).map_err(|e| e.to_string())?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Read;

    #[test]
    fn lesson_package_export_is_bound_to_main_and_a_single_filename() {
        let ticket = "12345678-1234-1234-1234-123456789abc";
        for (window, id, name) in [
            ("room-canvas", ticket, "Test.tafelraum"),
            ("main", "../archive", "Test.tafelraum"),
            ("main", ticket, "../Test.tafelraum"),
            ("main", ticket, "/tmp/Test.tafelraum"),
            ("main", ticket, "Test.pdf"),
        ] {
            assert_eq!(
                export_source(window, id, name).unwrap_err(),
                "Invalid lesson export"
            );
        }
    }

    #[test]
    fn lesson_selection_requires_its_own_ticket_file() {
        let ticket = format!(
            "{:036x}",
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        );
        let root = std::env::temp_dir().join(format!(".tafelraum-transfer-{ticket}"));
        fs::create_dir(&root).unwrap();
        fs::write(root.join("selection.zip"), b"zip").unwrap();
        assert!(export_source("main", &ticket, "Lessons.zip").is_ok());
        assert!(export_source("main", &ticket, "Lesson.tafelraum").is_err());
        assert!(export_source("main", &ticket, "../Lessons.zip").is_err());
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn lesson_package_never_publishes_partial_or_replaces_existing() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("lesson.tafelraum");
        let failure = std::io::Error::other("interrupted");
        let reader = (&b"partial"[..]).chain(Broken(failure));
        assert!(publish(reader, &path).is_err());
        assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 0);
        publish(&b"complete"[..], &path).unwrap();
        assert!(publish(&b"second"[..], &path).is_err());
        assert_eq!(fs::read(path).unwrap(), b"complete");
    }

    #[test]
    fn lesson_package_open_handle_outlasts_review_ticket() {
        let dir = tempfile::tempdir().unwrap();
        let ticket = dir.path().join("lesson.tafelraum");
        let target = dir.path().join("export.tafelraum");
        fs::write(&ticket, b"saved").unwrap();
        let source = File::open(&ticket).unwrap();
        fs::remove_file(ticket).unwrap();
        publish(source, &target).unwrap();
        assert_eq!(fs::read(target).unwrap(), b"saved");
    }

    struct Broken(std::io::Error);
    impl Read for Broken {
        fn read(&mut self, _: &mut [u8]) -> std::io::Result<usize> {
            Err(std::io::Error::other(self.0.to_string()))
        }
    }
}

#[cfg(target_os = "macos")]
#[tauri::command]
pub async fn share_lesson_package(
    window: tauri::WebviewWindow,
    ticket: String,
    name: String,
    anchor: [f64; 4],
) -> Result<bool, String> {
    use std::{
        ffi::{c_char, c_void, CString},
        os::unix::ffi::OsStrExt,
        sync::mpsc,
    };

    extern "C" {
        fn tafelraum_share(
            view: *mut c_void,
            path: *const c_char,
            anchor: *const f64,
            context: *mut c_void,
            finish: extern "C" fn(*mut c_void, i32),
        );
    }
    extern "C" fn finish(context: *mut c_void, result: i32) {
        // The native session consumes the completion exactly once, including cancellation.
        let sender = unsafe { Box::from_raw(context.cast::<mpsc::SyncSender<i32>>()) };
        let _ = sender.send(result);
    }

    tauri::async_runtime::spawn_blocking(move || {
        if !anchor.iter().all(|n| (0.0..=1.0).contains(n)) || anchor[2] == 0.0 || anchor[3] == 0.0 {
            return Err("Invalid share anchor".into());
        }
        let (dir, source) = export_source(window.label(), &ticket, &name)?;
        // A service may edit the file. Keep its copy separate from the reviewed original.
        let share = tempfile::tempdir_in(dir).map_err(|e| e.to_string())?;
        let file = share.path().join(name);
        publish(source, &file)?;
        let path = CString::new(file.as_os_str().as_bytes()).map_err(|e| e.to_string())?;
        let (send, receive) = mpsc::sync_channel::<i32>(1);
        window
            .with_webview(move |webview| unsafe {
                tafelraum_share(
                    webview.inner(),
                    path.as_ptr(),
                    anchor.as_ptr(),
                    Box::into_raw(Box::new(send)).cast(),
                    finish,
                );
            })
            .map_err(|e| e.to_string())?;
        // Keep the named file alive until the service completes, not just until selection.
        match receive.recv().map_err(|e| e.to_string())? {
            1 => Ok(true),
            0 => Ok(false),
            _ => Err("Sharing unavailable".into()),
        }
    })
    .await
    .map_err(|e| e.to_string())?
}
