// macOS owns Keychain identity, entry and the lifetime of the child pipe.
// Neither a local HTTP route nor a child-supplied path is a credential authority.
use super::{DesktopRelease, ServerProcess};
use std::process::Child;
#[cfg(any(not(debug_assertions), test))]
use std::time::{Duration, Instant};
use tauri::{AppHandle, Manager, WebviewWindow};

#[cfg(not(debug_assertions))]
const APPROVAL_WINDOW: Duration = Duration::from_secs(3);
#[cfg(any(all(target_os = "macos", not(debug_assertions)), test))]
const MEDIA_KEYCHAIN_WINDOW: Duration = Duration::from_secs(90);
#[cfg(any(all(target_os = "macos", not(debug_assertions)), test))]
const MEDIA_FOCUS_GRACE: Duration = Duration::from_secs(2);

#[cfg(any(all(target_os = "macos", not(debug_assertions)), test))]
fn media_focus_deadline(keychain_start: Instant, keychain_returned: Instant) -> Instant {
    (keychain_start + MEDIA_KEYCHAIN_WINDOW).min(keychain_returned + MEDIA_FOCUS_GRACE)
}

// None means the trusted window or child is gone. Only missing focus may recover.
#[cfg(any(all(target_os = "macos", not(debug_assertions)), test))]
fn wait_for_media_focus(deadline: Instant, mut current: impl FnMut() -> Option<bool>) -> bool {
    while Instant::now() < deadline {
        match current() {
            Some(true) => return current() == Some(true) && Instant::now() < deadline,
            Some(false) => std::thread::sleep(
                deadline.saturating_duration_since(Instant::now()).min(Duration::from_millis(40)),
            ),
            None => return false,
        }
    }
    false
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
        Some("lesson-chat-v1" | "media-v1" | "search-v1") => {
            lane(release) == Some(true) && !release.updates_enabled
        }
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

fn teacher_origin(window: &WebviewWindow, port: u16) -> bool {
    window.url().is_ok_and(|url| {
        url.origin().ascii_serialization() == format!("http://127.0.0.1:{port}")
            && matches!(url.path(), "/" | "/index.html")
    })
}

fn teacher(window: &WebviewWindow, port: u16) -> bool {
    window.label() == "main"
        && window.is_focused().unwrap_or(false)
        && teacher_origin(window, port)
}

#[cfg(all(target_os = "macos", not(debug_assertions)))]
fn media_teacher_focus(app: &AppHandle, pid: u32, port: u16) -> Option<bool> {
    let window = app.get_webview_window("main")?;
    if !teacher_origin(&window, port) {
        return None;
    }
    let focused = window.is_focused().ok()?;
    owns_child(app, pid).then_some(focused)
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
    use std::io::Write;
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
    let valid = || {
        approved
            && (protocol != Some("search-v1") || handle.get_webview_window("main")
                .is_some_and(|window| teacher(&window, release.port)))
            && start.elapsed() < APPROVAL_WINDOW
            && owns_child(handle, pid)
    };
    if direct && valid() {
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
                    Some(start) => wait_for_media_focus(
                        media_focus_deadline(start, Instant::now()),
                        || media_teacher_focus(handle, pid, release.port),
                    ),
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
    fn focus_grace_is_capped_by_the_remaining_keychain_window() {
        let start = Instant::now();
        let returned_early = start + Duration::from_secs(5);
        assert_eq!(media_focus_deadline(start, returned_early), returned_early + MEDIA_FOCUS_GRACE);
        let returned_late = start + Duration::from_secs(89);
        assert_eq!(media_focus_deadline(start, returned_late), start + MEDIA_KEYCHAIN_WINDOW);
        let returned_after_limit = start + MEDIA_KEYCHAIN_WINDOW + Duration::from_millis(1);
        assert!(media_focus_deadline(start, returned_after_limit) < returned_after_limit);
    }

    #[test]
    fn media_focus_can_return_only_with_a_final_valid_snapshot() {
        let deadline = Instant::now() + MEDIA_FOCUS_GRACE;
        let mut focus = [Some(false), Some(true), Some(true)].into_iter();
        assert!(wait_for_media_focus(deadline, || focus.next().flatten()));
        assert!(focus.next().is_none());

        // Losing the child or origin ends the wait, even if a later check would pass.
        let mut focus = [Some(false), None, Some(true)].into_iter();
        assert!(!wait_for_media_focus(deadline, || focus.next().flatten()));
        assert_eq!(focus.next(), Some(Some(true)));

        for final_state in [Some(false), None] {
            let mut focus = [Some(true), final_state, Some(true)].into_iter();
            assert!(!wait_for_media_focus(deadline, || focus.next().flatten()));
            assert_eq!(focus.next(), Some(Some(true)));
        }
        let deadline = Instant::now() + Duration::from_millis(10);
        assert!(!wait_for_media_focus(deadline, || Some(false)));
        assert!(!wait_for_media_focus(deadline, || panic!("Expired focus wait was retried")));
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
                for protocol in ["media-v1", "lesson-chat-v1", "search-v1"] {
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
