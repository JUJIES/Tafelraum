// macOS owns Keychain identity, entry and the lifetime of the child pipe.
// Neither a local HTTP route nor a child-supplied path is a credential authority.
use super::{DesktopRelease, ServerProcess};
use std::process::Child;
#[cfg(all(target_os = "macos", any(not(debug_assertions), test)))]
use std::{
    io::{self, Write},
    process::ChildStdin,
    sync::{mpsc, Arc, Mutex},
};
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
    fn teacher_ai_manage(identity: KeychainIdentity, english: bool);
    fn teacher_ai_read(identity: KeychainIdentity, destination: *mut u8, capacity: usize) -> usize;
}

// Shared with ai_keychain.m. Never use a default identity for an unknown lane.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(u8)]
enum KeychainIdentity {
    Public = 0,
    Colleagues = 1,
    Development = 2,
}

fn lane(release: &DesktopRelease) -> Option<KeychainIdentity> {
    if release.development_mac() {
        return Some(KeychainIdentity::Development);
    }
    match (release.channel, release.port) {
        ("public", 49318) => Some(KeychainIdentity::Public),
        ("colleagues", 49317) => Some(KeychainIdentity::Colleagues),
        _ => None,
    }
}

#[cfg(any(not(debug_assertions), test))]
fn allows_protocol(release: &DesktopRelease, protocol: Option<&str>) -> bool {
    match protocol {
        Some("lesson-chat-v1" | "media-v1" | "search-v1" | "image-v1") => {
            release.supports_teacher_chat()
        }
        Some("tafelraum-v1" | "video-lab-v1") => lane(release).is_some(),
        _ => false,
    }
}

#[cfg(all(target_os = "macos", any(not(debug_assertions), test)))]
struct PipeState {
    input: Option<ChildStdin>,
    generation: u64,
    change: Option<MediaChangeAck>,
}

#[cfg(all(target_os = "macos", any(not(debug_assertions), test)))]
enum MediaChangeAck {
    Pending(mpsc::Sender<()>),
    Received,
}

#[cfg(all(target_os = "macos", any(not(debug_assertions), test)))]
impl PipeState {
    fn media_generation(&self) -> Option<u64> {
        (self.change.is_none() && self.input.is_some()).then_some(self.generation)
    }
}

#[cfg(all(target_os = "macos", any(not(debug_assertions), test)))]
pub(super) struct ApprovalPipe(Mutex<PipeState>);

#[cfg(all(target_os = "macos", any(not(debug_assertions), test)))]
impl ApprovalPipe {
    pub(super) fn new(input: ChildStdin) -> Self {
        Self(Mutex::new(PipeState { input: Some(input), generation: 0, change: None }))
    }

    pub(super) fn media_generation(&self) -> Option<u64> {
        self.0.lock().ok()?.media_generation()
    }

    // The generation check and the complete reply share the lock used by a
    // change. An older reader cannot send a key across that boundary.
    fn send(
        &self,
        generation: Option<u64>,
        send: impl FnOnce(&mut ChildStdin) -> io::Result<()>,
    ) -> bool {
        self.0.lock().is_ok_and(|mut state| {
            if generation.is_some() && generation != state.media_generation() {
                return false;
            }
            state.input.as_mut().is_some_and(|input| send(input).is_ok())
        })
    }

    fn begin_change(self: &Arc<Self>) -> Result<(MediaChange, mpsc::Receiver<()>), ()> {
        let mut state = self.0.lock().map_err(|_| ())?;
        let generation = state.media_generation().and_then(|current| current.checked_add(1)).ok_or(())?;
        let (ack, wait) = mpsc::channel();
        writeln!(state.input.as_mut().ok_or(())?, "TAFELRAUM_AI_MEDIA_LOCK {generation}")
            .map_err(|_| ())?;
        state.generation = generation;
        state.change = Some(MediaChangeAck::Pending(ack));
        Ok((MediaChange { pipe: self.clone(), generation }, wait))
    }

    pub(super) fn acknowledge(&self, line: &str) -> bool {
        let Some(generation) = line.trim_end().strip_prefix("TAFELRAUM_AI_MEDIA_LOCKED ") else {
            return false;
        };
        if let Ok(mut state) = self.0.lock() {
            if generation.parse::<u64>() == Ok(state.generation) {
                if let Some(change) = state.change.as_mut() {
                    if let MediaChangeAck::Pending(ack) = std::mem::replace(change, MediaChangeAck::Received) {
                        let _ = ack.send(());
                    }
                }
            }
        }
        true
    }

    pub(super) fn disconnect(&self) {
        if let Ok(mut state) = self.0.lock() {
            state.input.take();
            state.change.take();
        }
    }
}

#[cfg(all(target_os = "macos", any(not(debug_assertions), test)))]
struct MediaChange {
    pipe: Arc<ApprovalPipe>,
    generation: u64,
}

#[cfg(all(target_os = "macos", any(not(debug_assertions), test)))]
impl Drop for MediaChange {
    fn drop(&mut self) {
        if let Ok(mut state) = self.pipe.0.lock() {
            if state.change.take().is_none() {
                return;
            }
            if state.input.as_mut().is_some_and(|input| {
                writeln!(input, "TAFELRAUM_AI_MEDIA_UNLOCK {}", self.generation).is_err()
            }) {
                state.input.take();
            }
        }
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
            .is_ok_and(|mut slot| slot.as_mut().is_some_and(|server| alive(&mut server.child, pid)))
    })
}

pub(super) fn teacher_origin(window: &WebviewWindow, port: u16) -> bool {
    window.label() == "main" && window.url().is_ok_and(|url| {
        url.origin().ascii_serialization() == format!("http://127.0.0.1:{port}")
            && matches!(url.path(), "/" | "/index.html")
    })
}

pub(super) fn teacher(window: &WebviewWindow, port: u16) -> bool {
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
        let identity = lane(&release).ok_or(())?;
        let port = release.port;
        if !teacher(&window, port) {
            return Err(());
        }
        let pid = app
            .try_state::<ServerProcess>()
            .and_then(|server| server.0.lock().ok()?.as_ref().map(|server| server.child.id()))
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
        #[cfg(not(debug_assertions))]
        let media_change = if allows_protocol(&release, Some("media-v1")) {
            let pipe = app.state::<ServerProcess>().0.lock().map_err(|_| ())?.as_ref()
                .filter(|server| server.child.id() == pid)
                .and_then(|server| server.approval.clone())
                .ok_or(())?;
            let (change, ack) = pipe.begin_change()?;
            let change = tauri::async_runtime::spawn_blocking(move || {
                ack.recv_timeout(APPROVAL_WINDOW).map_err(|_| ())?;
                Ok::<_, ()>(change)
            })
            .await
            .map_err(|_| ())??;
            Some(change)
        } else {
            None
        };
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
                let english = super::ui_language::is_english(&app);
                // AppKit owns the secure text field. No credentials cross Tauri IPC.
                unsafe {
                    teacher_ai_manage(identity, english);
                }
                #[cfg(not(debug_assertions))]
                drop(media_change);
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

#[cfg(all(target_os = "macos", not(debug_assertions)))]
fn website(handle: &AppHandle, pid: u32, line: &str, pipe: &ApprovalPipe, port: u16) {
    use base64::{engine::general_purpose::STANDARD, Engine};
    use std::ffi::CString;
    extern "C" {
        fn teacher_site_item(scope: *const std::ffi::c_char, domain: *const std::ffi::c_char,
            operation: i32, english: bool, output: *mut u8, capacity: usize) -> usize;
    }
    let parts: Vec<_> = line.split_whitespace().collect();
    let ["TAFELRAUM_AI_CHECK", challenge, scope, host, operation, "website-v1"] = parts.as_slice() else { return };
    let operation = match *operation {
        "key" => 1, "read" => 2, "save" => 3, "forget" => 4, "erase" => 5, _ => return,
    };
    if challenge.len() != 36 || !challenge.bytes().all(|b| b.is_ascii_hexdigit() || b == b'-')
        || scope.len() != 64 || !scope.bytes().all(|b| b.is_ascii_hexdigit())
        || host.len() > 253 || !host.contains('.') || !host.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || matches!(b, b'-' | b'.')) {
        return;
    }
    let trusted = || owns_child(handle, pid) && handle.get_webview_window("main")
        .is_some_and(|window| teacher_origin(&window, port));
    if !trusted() { return; }
    let scope = CString::new(*scope).unwrap();
    let host = CString::new(*host).unwrap();
    let mut buffer = [0u8; 8192];
    let length = unsafe { teacher_site_item(scope.as_ptr(), host.as_ptr(), operation,
        super::ui_language::is_english(handle), buffer.as_mut_ptr(), buffer.len()) };
    if trusted() && length <= buffer.len() {
        let reply = if length == 0 { "-".to_owned() } else { STANDARD.encode(&buffer[..length]) };
        pipe.send(None, |input| writeln!(input, "TAFELRAUM_SITE_REPLY {challenge} {reply}"));
    }
    buffer.fill(0);
}

#[cfg(all(target_os = "macos", not(debug_assertions)))]
pub(super) fn answer(
    handle: &AppHandle,
    pid: u32,
    line: &str,
    pipe: &ApprovalPipe,
    media_generation: Option<u64>,
) {
    let release = handle.state::<DesktopRelease>();
    let Some(identity) = lane(&release) else {
        return;
    };
    let protocol = line.split_whitespace().last();
    if protocol == Some("website-v1") && release.supports_teacher_chat() {
        return website(handle, pid, line, pipe, release.port);
    }
    let lesson_chat = protocol == Some("lesson-chat-v1");
    if !allows_protocol(&release, protocol) {
        return;
    }
    let Some((challenge, script, direct)) = super::teacher_ai_query(line, release.port) else {
        return;
    };
    let current_media = || protocol != Some("media-v1")
        || media_generation.is_some_and(|generation| pipe.media_generation() == Some(generation));
    if !current_media() {
        return;
    }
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
            && (!matches!(protocol, Some("search-v1" | "image-v1")) || handle.get_webview_window("main")
                .is_some_and(|window| teacher(&window, release.port)))
            && start.elapsed() < APPROVAL_WINDOW
            && owns_child(handle, pid)
    };
    if direct && valid() {
        let keychain_start = if protocol == Some("media-v1") {
            // Receipt of this phase changes only the pipe's Keychain deadline.
            let start = Instant::now();
            if !pipe.send(media_generation, |input| {
                writeln!(input, "TAFELRAUM_AI_REPLY {challenge} approved")
            }) {
                return;
            }
            Some(start)
        } else {
            None
        };
        let mut bytes = [0u8; 512];
        let length = unsafe { teacher_ai_read(identity, bytes.as_mut_ptr(), bytes.len()) };
        let sent = length > 0
            && match keychain_start {
                Some(start) => wait_for_media_focus(
                    media_focus_deadline(start, Instant::now()),
                    || current_media().then(|| media_teacher_focus(handle, pid, release.port)).flatten(),
                ),
                None => valid(),
            }
            && pipe.send(media_generation, |input| {
                write!(input, "TAFELRAUM_AI_REPLY {challenge} key ")?;
                input.write_all(&bytes[..length])?;
                input.write_all(b"\n")
            });
        for byte in &mut bytes {
            unsafe {
                std::ptr::write_volatile(byte, 0);
            }
        }
        if sent {
            return;
        }
    }
    let result = if !direct && valid() { "yes" } else { "no" };
    pipe.send(media_generation, |input| {
        writeln!(input, "TAFELRAUM_AI_REPLY {challenge} {result}")
    });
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
        for (port, updates_enabled) in [(49326, false), (49326, true), (49317, false), (49318, false)] {
            let release = DesktopRelease { channel: "development", port, updates_enabled };
            let allowed = cfg!(all(target_os = "macos", target_arch = "aarch64"))
                && port == 49326 && !updates_enabled;
            assert_eq!(lane(&release), allowed.then_some(KeychainIdentity::Development));
            assert_eq!(allows_protocol(&release, Some("lesson-chat-v1")), allowed);
            assert!(!release.official_public_mac());
        }
        for (channel, port, expected) in [
            ("public", 49318, Some(KeychainIdentity::Public)),
            ("colleagues", 49317, Some(KeychainIdentity::Colleagues)),
            ("public", 49317, None),
            ("colleagues", 49318, None),
            ("manual", 49318, None),
            ("qa-macos", 49321, None),
        ] {
            for updates_enabled in [false, true] {
                let release = DesktopRelease { channel, port, updates_enabled };
                assert_eq!(lane(&release), expected);
                for protocol in ["media-v1", "lesson-chat-v1", "search-v1", "image-v1"] {
                    assert_eq!(allows_protocol(&release, Some(protocol)), expected == Some(KeychainIdentity::Colleagues)
                        || (expected == Some(KeychainIdentity::Public) && updates_enabled && cfg!(all(target_os = "macos", target_arch = "aarch64"))));
                }
                for protocol in ["tafelraum-v1", "video-lab-v1"] {
                    assert_eq!(allows_protocol(&release, Some(protocol)), expected.is_some());
                }
                assert!(!allows_protocol(&release, Some("unknown")));
            }
        }
    }
    #[cfg(target_os = "macos")]
    #[test]
    fn media_change_requires_current_ack_and_discards_old_generation() {
        let mut peer = std::process::Command::new("/bin/cat")
            .stdin(std::process::Stdio::piped())
            .stdout(std::process::Stdio::piped())
            .spawn()
            .unwrap();
        let pipe = Arc::new(ApprovalPipe::new(peer.stdin.take().unwrap()));
        let stale = pipe.media_generation();
        assert_eq!(stale, Some(0));

        let (change, ack) = pipe.begin_change().unwrap();
        assert!(pipe.begin_change().is_err());
        assert_eq!(pipe.media_generation(), None);
        assert!(pipe.acknowledge("TAFELRAUM_AI_MEDIA_LOCKED 99"));
        assert_eq!(ack.try_recv(), Err(mpsc::TryRecvError::Empty));
        assert!(pipe.acknowledge("TAFELRAUM_AI_MEDIA_LOCKED 1\n"));
        assert_eq!(ack.try_recv(), Ok(()));
        assert!(!pipe.send(stale, |_| panic!("Stale media reply during change")));
        assert!(pipe.send(None, |input| writeln!(input, "unrelated reply")));
        drop(change);
        assert!(!pipe.send(stale, |_| panic!("Stale media reply after change")));
        assert!(pipe.send(pipe.media_generation(), |input| writeln!(input, "fresh media reply")));

        let (change, ack) = pipe.begin_change().unwrap();
        assert!(pipe.acknowledge("TAFELRAUM_AI_MEDIA_LOCKED 1"));
        assert_eq!(ack.try_recv(), Err(mpsc::TryRecvError::Empty));
        pipe.disconnect();
        assert_eq!(ack.try_recv(), Err(mpsc::TryRecvError::Disconnected));
        drop(change);
        assert_eq!(pipe.media_generation(), None);
        let output = peer.wait_with_output().unwrap();
        assert!(output.status.success());
        assert_eq!(String::from_utf8(output.stdout).unwrap(), concat!(
            "TAFELRAUM_AI_MEDIA_LOCK 1\n",
            "unrelated reply\n",
            "TAFELRAUM_AI_MEDIA_UNLOCK 1\n",
            "fresh media reply\n",
            "TAFELRAUM_AI_MEDIA_LOCK 2\n",
        ));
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
