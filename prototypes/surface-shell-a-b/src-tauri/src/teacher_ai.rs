// macOS owns Keychain identity, entry and the lifetime of the child pipe.
// Neither a local HTTP route nor a child-supplied path is a credential authority.
use super::{DesktopRelease, ServerProcess};
use std::process::Child;
#[cfg(any(not(debug_assertions), test))]
use std::time::Duration;
use tauri::{AppHandle, Manager, WebviewWindow};

#[cfg(any(not(debug_assertions), test))]
const APPROVAL_WINDOW: Duration = Duration::from_secs(3);
#[cfg(any(not(debug_assertions), test))]
const MEDIA_KEYCHAIN_WINDOW: Duration = Duration::from_secs(90);

#[cfg(any(not(debug_assertions), test))]
fn media_keychain_current(elapsed: Duration, child_current: bool, teacher_current: bool) -> bool {
    elapsed < MEDIA_KEYCHAIN_WINDOW && child_current && teacher_current
}

#[cfg(target_os = "macos")]
extern "C" {
    fn teacher_ai_manage(colleagues: bool, english: bool);
    fn teacher_ai_read(colleagues: bool, destination: *mut u8, capacity: usize) -> usize;
}

fn lane(release: &DesktopRelease) -> Option<bool> {
    match (release.channel, release.port) {
        ("public", 49318) => Some(false),
        ("colleagues", 49317) => Some(true),
        _ => None,
    }
}

#[cfg(any(not(debug_assertions), test))]
fn allows_protocol(release: &DesktopRelease, protocol: Option<&str>) -> bool {
    match protocol {
        Some("lesson-chat-v1" | "media-v1") => lane(release) == Some(true) && !release.updates_enabled,
        Some("tafelraum-v1" | "video-lab-v1") => lane(release).is_some(),
        _ => false,
    }
}

fn alive(child: &mut Child, pid: u32) -> bool {
    child.id() == pid && matches!(child.try_wait(), Ok(None))
}

fn owns_child(app: &AppHandle, pid: u32) -> bool {
    app.try_state::<ServerProcess>().is_some_and(|server| {
        server
            .0
            .lock()
            .is_ok_and(|mut slot| slot.as_mut().is_some_and(|child| alive(child, pid)))
    })
}

fn teacher(window: &WebviewWindow, port: u16) -> bool {
    window.label() == "main"
        && window.is_focused().unwrap_or(false)
        && window.url().is_ok_and(|url| {
            url.origin().ascii_serialization() == format!("http://127.0.0.1:{port}")
                && matches!(url.path(), "/" | "/index.html")
        })
}

#[tauri::command]
pub(super) async fn manage_ai_connection(window: WebviewWindow, app: AppHandle) -> Result<(), ()> {
    #[cfg(target_os = "macos")]
    {
        let release = app.state::<DesktopRelease>();
        let colleagues = lane(&release).ok_or(())?;
        let port = release.port;
        if !teacher(&window, port) {
            return Err(());
        }
        let pid = app
            .try_state::<ServerProcess>()
            .and_then(|server| server.0.lock().ok()?.as_ref().map(Child::id))
            .ok_or(())?;
        if !owns_child(&app, pid) {
            return Err(());
        }
        let (tx, rx) = std::sync::mpsc::channel();
        window
            .eval_with_callback(
                "window === window.top && document.hasFocus() && navigator.userActivation.isActive",
                move |result| {
                    let _ = tx.send(result == "true");
                },
            )
            .map_err(|_| ())?;
        let active = tauri::async_runtime::spawn_blocking(move || {
            rx.recv_timeout(std::time::Duration::from_secs(1))
                .unwrap_or(false)
        })
        .await
        .map_err(|_| ())?;
        if !active {
            return Err(());
        }
        let (finished, wait) = std::sync::mpsc::channel();
        window
            .clone()
            .run_on_main_thread(move || {
                static BUSY: std::sync::atomic::AtomicBool =
                    std::sync::atomic::AtomicBool::new(false);
                use std::sync::atomic::Ordering;
                if !teacher(&window, port)
                    || !owns_child(&app, pid)
                    || BUSY.swap(true, Ordering::AcqRel)
                {
                    let _ = finished.send(Err(()));
                    return;
                }
                let english =
                    super::ui_language::translate(&app, "KI-Anschluss") == "AI connection";
                // AppKit owns the secure text field. No credentials cross Tauri IPC.
                unsafe {
                    teacher_ai_manage(colleagues, english);
                }
                BUSY.store(false, Ordering::Release);
                let _ = finished.send(Ok(()));
            })
            .map_err(|_| ())?;
        tauri::async_runtime::spawn_blocking(move || wait.recv().unwrap_or(Err(())))
            .await
            .map_err(|_| ())?
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = (window, app);
        Err(())
    }
}

#[cfg(not(debug_assertions))]
pub(super) fn answer(
    handle: &AppHandle,
    pid: u32,
    line: &str,
    input: &mut std::process::ChildStdin,
) {
    use std::{io::Write, time::Instant};
    let release = handle.state::<DesktopRelease>();
    let Some(colleagues) = lane(&release) else {
        return;
    };
    let protocol = line.split_whitespace().last();
    let lesson_chat = protocol == Some("lesson-chat-v1");
    if !allows_protocol(&release, protocol) {
        return;
    }
    let Some((challenge, script, direct)) = super::teacher_ai_query(line, release.port) else {
        return;
    };
    let start = Instant::now();
    let approved = owns_child(handle, pid)
        && handle.get_webview_window("main").is_some_and(|window| {
            if !lesson_chat && !teacher(&window, release.port) {
                return false;
            }
            let (tx, rx) = std::sync::mpsc::channel();
            window
                .eval_with_callback(script, move |value| {
                    let _ = tx.send(value == "true");
                })
                .is_ok()
                && rx.recv_timeout(Duration::from_secs(2)).unwrap_or(false)
        });
    let valid = || approved && start.elapsed() < APPROVAL_WINDOW && owns_child(handle, pid);
    if valid() && direct {
        #[cfg(target_os = "macos")]
        {
            let keychain_start = if protocol == Some("media-v1") {
                // Receipt of this phase changes only the pipe's Keychain deadline.
                let start = Instant::now();
                if writeln!(input, "TAFELRAUM_AI_REPLY {challenge} approved").is_err() {
                    return;
                }
                Some(start)
            } else {
                None
            };
            let mut bytes = [0u8; 512];
            let length = unsafe { teacher_ai_read(colleagues, bytes.as_mut_ptr(), bytes.len()) };
            let sent = length > 0
                && match keychain_start {
                    Some(start) => {
                        let teacher_current = handle.get_webview_window("main")
                            .is_some_and(|window| teacher(&window, release.port));
                        let child_current = owns_child(handle, pid);
                        media_keychain_current(start.elapsed(), child_current, teacher_current)
                    }
                    None => valid(),
                }
                && write!(input, "TAFELRAUM_AI_REPLY {challenge} key ").is_ok()
                && input.write_all(&bytes[..length]).is_ok()
                && input.write_all(b"\n").is_ok();
            for byte in &mut bytes {
                unsafe {
                    std::ptr::write_volatile(byte, 0);
                }
            }
            if sent {
                return;
            }
        }
        #[cfg(not(target_os = "macos"))]
        let _ = colleagues;
    }
    let result = if !direct && valid() { "yes" } else { "no" };
    let _ = writeln!(input, "TAFELRAUM_AI_REPLY {challenge} {result}");
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn media_keychain_deadline_also_requires_the_current_child_and_teacher() {
        assert!(media_keychain_current(APPROVAL_WINDOW, true, true));
        assert!(media_keychain_current(MEDIA_KEYCHAIN_WINDOW - Duration::from_millis(1), true, true));
        assert!(!media_keychain_current(MEDIA_KEYCHAIN_WINDOW, true, true));
        assert!(!media_keychain_current(Duration::ZERO, false, true));
        assert!(!media_keychain_current(Duration::ZERO, true, false));
    }

    #[test]
    fn only_fixed_desktop_lanes_select_a_keychain_identity() {
        for (channel, port, expected) in [
            ("public", 49318, Some(false)),
            ("colleagues", 49317, Some(true)),
            ("public", 49317, None),
            ("colleagues", 49318, None),
            ("manual", 49318, None),
            ("qa-macos", 49321, None),
        ] {
            for updates_enabled in [false, true] {
                let release = DesktopRelease { channel, port, updates_enabled };
                assert_eq!(lane(&release), expected);
                for protocol in ["media-v1", "lesson-chat-v1"] {
                    assert_eq!(allows_protocol(&release, Some(protocol)), expected == Some(true) && !updates_enabled);
                }
                for protocol in ["tafelraum-v1", "video-lab-v1"] {
                    assert_eq!(allows_protocol(&release, Some(protocol)), expected.is_some());
                }
                assert!(!allows_protocol(&release, Some("unknown")));
            }
        }
    }
    #[cfg(unix)]
    #[test]
    fn an_unrelated_or_exited_child_never_authorizes_a_transfer() {
        let mut child = std::process::Command::new("/bin/cat")
            .stdin(std::process::Stdio::piped())
            .spawn()
            .unwrap();
        let id = child.id();
        assert!(alive(&mut child, id));
        assert!(!alive(&mut child, std::process::id()));
        drop(child.stdin.take());
        child.wait().unwrap();
        assert!(!alive(&mut child, id));
    }
}
