//! macOS Room transitions are serialized on a worker; AppKit remains on its main thread.
use super::RoomDisplayReply;
use serde::Deserialize;
use std::{
    ffi::{c_char, c_void, CStr},
    ptr,
    sync::{mpsc, Arc, Condvar, Mutex},
    time::Duration,
};
use tauri::{AppHandle, Emitter, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

#[derive(Clone, Copy, Default)]
#[repr(C)]
struct Displays {
    source: u32,
    target: u32,
    original_follower: u32,
    source_identity: u64,
    target_identity: u64,
    changed_mirroring: bool,
    selection_cancelled: bool,
    remember_target: bool,
    topology_identity: u64,
}
extern "C" {
    fn room_observe_displays();
    fn room_display_inventory(teacher: *mut c_void, changed: extern "C" fn()) -> *mut c_char;
    fn room_prepare_start(
        teacher: *mut c_void,
        question: *const c_char,
        cancel: *const c_char,
        no_display: *const c_char,
        open_window: *const c_char,
        displays: *mut Displays,
        deadline: *mut f64,
    ) -> *mut c_char;
    fn room_choose_displays(
        teacher: *mut c_void,
        room: *mut c_void,
        question: *const c_char,
        cancel: *const c_char,
        confirmed: *mut Displays,
    ) -> *mut c_char;
    fn room_current_route(teacher: *mut c_void, room: *mut c_void, displays: *mut Displays) -> bool;
    fn room_start_devices_unchanged(displays: Displays) -> bool;
    fn room_pair_missing(pair: Displays) -> bool;
    fn room_remember_displays(displays: Displays);
    fn room_connect_board(room: *mut c_void, target: u32, changed: extern "C" fn());
    fn room_board_permission_blocked(room: *mut c_void) -> bool;
    fn room_open_board_settings(room: *mut c_void) -> bool;
    fn room_place_manual(room: *mut c_void) -> *mut c_char;
    fn room_recover_window(room: *mut c_void) -> *mut c_char;
    fn room_place_start(room: *mut c_void, displays: Displays, deadline: f64) -> *mut c_char;
    fn room_finish_fullscreen(room: *mut c_void);
    fn room_verify_displays(teacher: *mut c_void, room: *mut c_void, displays: Displays) -> bool;
    fn room_mirror_leader(displays: Displays) -> u32;
    fn room_mirror_displays(displays: Displays) -> *mut c_char;
    fn room_restore_displays(displays: Displays) -> *mut c_char;
    fn room_retain_window(window: *mut c_void) -> *mut c_void;
    fn room_release_window(window: *mut c_void);
    fn free(memory: *mut c_void);
}
pub fn observe_displays() {
    unsafe { room_observe_displays() };
}

// Fixed labels only. Never log window titles, device identifiers, channels or IPC errors.
fn log_display(app: &AppHandle, event: &'static str, elapsed: Duration) {
    if let Ok(dir) = app.path().app_log_dir() {
        write_display_log(&dir, event, elapsed);
    }
}

fn write_display_log(dir: &std::path::Path, event: &'static str, elapsed: Duration) {
    use std::{fs, io::Write, time::SystemTime};
    if fs::create_dir_all(dir).is_err() { return; }
    let path = dir.join("tafelraum-room.log");
    let reset = fs::metadata(&path).is_ok_and(|m| m.len() >= 64 * 1024);
    if let Ok(mut file) = fs::File::options().create(true).write(true)
        .append(!reset).truncate(reset).open(path) {
        let now = SystemTime::now().duration_since(SystemTime::UNIX_EPOCH).unwrap_or_default();
        let _ = writeln!(file, "{} {event} {}ms", now.as_secs(), elapsed.as_millis());
    }
}

fn mirror_ids(route: Displays) -> [String; 2] {
    let leader = unsafe { room_mirror_leader(route) };
    let follower = if leader == route.source { route.target } else { route.source };
    [leader.to_string(), follower.to_string()]
}
fn check(error: *mut c_char) -> Result<(), String> {
    if error.is_null() {
        return Ok(());
    }
    let text = unsafe { CStr::from_ptr(error).to_string_lossy().into_owned() };
    unsafe { free(error.cast()) };
    Err(text)
}
struct NativeWindow(*mut c_void);
impl NativeWindow {
    fn get(window: &WebviewWindow) -> Result<Self, String> {
        let (send, receive) = mpsc::sync_channel(1);
        window
            .with_webview(move |webview| {
                let ptr = webview.ns_window();
                let retained = if ptr.is_null() {
                    ptr::null_mut()
                } else {
                    unsafe { room_retain_window(ptr) }
                };
                let _ = send.send(retained as usize);
            })
            .map_err(|e| e.to_string())?;
        let handle = receive.recv().map_err(|e| e.to_string())? as *mut c_void;
        if handle.is_null() {
            Err("Das Fenster wurde geschlossen.".into())
        } else {
            Ok(Self(handle))
        }
    }
}
impl Drop for NativeWindow {
    fn drop(&mut self) {
        unsafe { room_release_window(self.0) }
    }
}

#[derive(Default)]
struct Lifetime {
    channel: String,
    destroyed: bool,
    mirror_close_sent: bool,
}
#[derive(Default, PartialEq, Eq)]
enum Phase {
    #[default]
    Starting,
    StartingManual,
    Ready,
}

#[derive(Default)]
struct Session {
    channel: String,
    displays: Displays,
    window: Option<Arc<(Mutex<Lifetime>, Condvar)>>,
    phase: Phase,
    closed_for_mirroring: bool,
}
static SESSION: Mutex<Option<Session>> = Mutex::new(None);

impl Session {
    fn confirmed(&self) -> bool {
        self.phase == Phase::Ready
    }

    fn paired(&self) -> bool {
        self.confirmed() && self.displays.target != 0
    }

    fn recover(&mut self, missing: impl FnOnce(Displays) -> bool,
               recover: impl FnOnce() -> Result<(), String>) -> Result<bool, String> {
        // Inventory may be stale after a reconnect, a new choice or an earlier recovery.
        if !self.paired() || !missing(self.displays) {
            return Ok(false);
        }
        self.displays = Displays::default();
        recover()?;
        Ok(true)
    }

    // Keep the original route for Abort until the first frame arrives.
    fn place_start(
        &mut self,
        target: u32,
        placement: Result<(), String>,
        manual: impl FnOnce() -> Result<(), String>,
    ) -> Result<bool, String> {
        let manual_start = target == 0 || placement.is_err();
        if let Err(error) = placement {
            eprintln!("Room: {error} – manuelle Platzierung");
        }
        if manual_start {
            manual()?;
            self.phase = Phase::StartingManual;
        }
        Ok(!manual_start)
    }

    fn finish_start(
        &mut self,
        verified: bool,
        manual: impl FnOnce() -> Result<(), String>,
    ) -> Result<bool, String> {
        if self.phase == Phase::StartingManual || !verified {
            if self.phase != Phase::StartingManual {
                manual()?;
            }
            self.displays = Displays::default();
        }
        self.phase = Phase::Ready;
        Ok(self.displays.target != 0)
    }

    fn restore_start_displays(
        &mut self,
        restore: impl FnOnce(Displays) -> Result<(), String>,
    ) -> Result<(), String> {
        let window_open = self
            .window
            .as_ref()
            .is_some_and(|window| !window.0.lock().unwrap().destroyed);
        if self.displays.changed_mirroring && !window_open {
            restore(self.displays)?;
            self.displays.changed_mirroring = false;
        }
        Ok(())
    }
}

// Reserve before JS may submit a start to the worker pool. A close revokes
// this channel even when its start worker has not run yet.
#[derive(Default)]
struct StartGate(Mutex<Option<(String, Arc<std::sync::atomic::AtomicBool>)>>);
impl StartGate {
    fn reserve(&self, channel: &str) {
        let mut slot = self.0.lock().unwrap();
        if let Some((_, token)) = slot.take() {
            token.store(true, std::sync::atomic::Ordering::Release);
        }
        *slot = Some((
            channel.into(),
            Arc::new(std::sync::atomic::AtomicBool::new(false)),
        ));
    }
    fn token(&self, channel: &str) -> Option<Arc<std::sync::atomic::AtomicBool>> {
        self.0
            .lock()
            .unwrap()
            .as_ref()
            .filter(|(id, _)| id == channel)
            .map(|(_, t)| t.clone())
    }
    fn cancel(&self, channel: &str) {
        if let Some(t) = self.token(channel) {
            t.store(true, std::sync::atomic::Ordering::Release);
        }
    }
    fn run<T>(
        &self,
        channel: &str,
        action: impl FnOnce(&std::sync::atomic::AtomicBool) -> Result<T, String>,
    ) -> Result<T, String> {
        let token = self.token(channel).ok_or("Room-Start wurde beendet.")?;
        if token.load(std::sync::atomic::Ordering::Acquire) {
            return Err("Room-Start wurde beendet.".into());
        }
        action(&token)
    }
}
static STARTS: StartGate = StartGate(Mutex::new(None));

fn open(app: &AppHandle, channel: &str, session: &mut Session) -> Result<WebviewWindow, String> {
    let url = super::room_url(app, channel)?;
    if let (Some(room), Some(lifetime)) = (app.get_webview_window("room-canvas"), &session.window) {
        let mut life = lifetime.0.lock().unwrap();
        if life.destroyed {
            return Err("Das vorherige Raumfenster wird geschlossen.".into());
        }
        life.channel = channel.into();
        drop(life);
        if room.url().map_err(|e| e.to_string())? != url {
            room.navigate(url).map_err(|e| e.to_string())?;
        }
        room.show().map_err(|e| e.to_string())?;
        return Ok(room);
    }
    let room = WebviewWindowBuilder::new(app, "room-canvas", WebviewUrl::External(url))
        .title("Room Canvas")
        // AppKit reveals the window after placing it on the target or primary screen.
        .visible(false)
        .focused(false)
        .inner_size(1280.0, 800.0)
        .min_inner_size(640.0, 400.0)
        .build()
        .map_err(|e| e.to_string())?;
    let lifetime = Arc::new((
        Mutex::new(Lifetime {
            channel: channel.into(),
            destroyed: false,
            mirror_close_sent: false,
        }),
        Condvar::new(),
    ));
    session.window = Some(lifetime.clone());
    let host = app.clone();
    room.on_window_event(move |event| {
        if matches!(event, tauri::WindowEvent::Destroyed) {
            let mut life = lifetime.0.lock().unwrap();
            life.destroyed = true;
            lifetime.1.notify_all();
            let _ = host.emit_to("main", "room-display-closed", life.channel.clone());
        }
    });
    super::room_fullscreen::install(&room)?;
    Ok(room)
}
fn close(app: &AppHandle, session: &Session, mirror: bool) -> Result<bool, String> {
    let Some(lifetime) = &session.window else {
        return Ok(false);
    };
    {
        let life = lifetime.0.lock().unwrap();
        if life.destroyed {
            return Ok(mirror && life.mirror_close_sent);
        }
    }
    let room = app
        .get_webview_window("room-canvas")
        .ok_or("Schließen des Raumfensters wurde nicht bestätigt.")?;
    let native = NativeWindow::get(&room)?;
    unsafe { room_finish_fullscreen(native.0) };
    {
        let mut life = lifetime.0.lock().unwrap();
        if life.destroyed {
            return Ok(mirror && life.mirror_close_sent);
        }
        life.mirror_close_sent = mirror;
    }
    if let Err(e) = room.close() {
        lifetime.0.lock().unwrap().mirror_close_sent = false;
        return Err(e.to_string());
    }
    let (life, _) = lifetime
        .1
        .wait_timeout_while(lifetime.0.lock().unwrap(), Duration::from_secs(5), |l| {
            !l.destroyed
        })
        .unwrap();
    if !life.destroyed {
        return Err("Schließen des Raumfensters wurde nicht bestätigt.".into());
    }
    Ok(true)
}
#[derive(Clone, Copy, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum Action {
    Reserve,
    IsOpen,
    Start,
    Choose,
    BoardSettings,
    Recover,
    Show,
    Confirm,
    Abort,
    Close,
    CloseAndMirror,
}

fn picker_text(app: &AppHandle, text: &str) -> std::ffi::CString {
    std::ffi::CString::new(super::ui_language::translate(app, text)).expect("UI catalogue string")
}

static HOST: std::sync::OnceLock<AppHandle> = std::sync::OnceLock::new();
extern "C" fn screens_changed() {
    if let Some(app) = HOST.get() {
        let _ = app.emit_to("main", "room-displays-changed", ());
    }
}
pub fn inventory(app: AppHandle) -> Result<serde_json::Value, String> {
    let teacher = NativeWindow::get(
        &app.get_webview_window("main")
            .ok_or("Das Lehrerfenster fehlt.")?,
    )?;
    HOST.get_or_init(|| app.clone());
    let p = unsafe { room_display_inventory(teacher.0, screens_changed) };
    if p.is_null() {
        return Err("Bildschirme nicht verfügbar.".into());
    }
    let result =
        unsafe { serde_json::from_slice::<serde_json::Value>(CStr::from_ptr(p).to_bytes()) };
    unsafe { free(p.cast()) };
    let mut result = result.map_err(|e| e.to_string())?;
    let slot = SESSION.lock().map_err(|_| "Room ist nicht verfügbar.")?;
    if let Some(session) = slot.as_ref().filter(|s| s.paired()) {
        if let Some(window) = app.get_webview_window("room-canvas") {
            let room = NativeWindow::get(&window)?;
            if unsafe { room_board_permission_blocked(room.0) } {
                result["boardBlockedChannel"] = serde_json::json!(session.channel);
            }
            let mut route = session.displays;
            if unsafe { room_current_route(teacher.0, room.0, &mut route) } {
                result["mirrorRoute"] = serde_json::json!(mirror_ids(route));
            }
        }
    }
    if let Some(session) = slot
        .as_ref()
        .filter(|s| s.paired() && unsafe { room_pair_missing(s.displays) })
    {
        result["disconnectedChannel"] = serde_json::Value::String(session.channel.clone());
    }
    Ok(result)
}

pub fn transition(
    app: AppHandle,
    channel: String,
    action: Action,
    selection: Option<[String; 2]>,
) -> Result<RoomDisplayReply, String> {
    let started = std::time::Instant::now();
    if action != Action::Choose {
        let result = transition_state(app.clone(), channel, action, selection);
        let event = match (&action, &result) {
            (Action::Start, Ok(true)) => "start.fullscreen",
            (Action::Start, Ok(false)) => "start.manual",
            (Action::Start, Err(_)) => "start.cancelled_or_failed",
            (Action::Confirm, Ok(true)) => "frame.fullscreen",
            (Action::Confirm, Ok(false)) => "frame.manual",
            (Action::Recover, Ok(true)) => "display.lost.manual",
            (Action::CloseAndMirror, Ok(_)) => "mirror.confirmed",
            (Action::CloseAndMirror, Err(_)) => "mirror.failed",
            (Action::Close, Ok(_)) => "close.plain",
            (Action::Abort, _) => "start.abort",
            (_, Err(_)) => "transition.failed",
            _ => return result.map(RoomDisplayReply::State),
        };
        log_display(&app, event, started.elapsed());
        return result.map(RoomDisplayReply::State);
    }
    let mut slot = SESSION.lock().map_err(|_| "Room ist nicht verfügbar.")?;
    let session = slot
        .as_mut()
        .filter(|s| s.channel == channel && s.confirmed())
        .ok_or("Die Raumansicht ist nicht bereit.")?;
    // Keep the receiver's first-frame confirmation. Revoke the mirror pair
    // even if obtaining either window fails before the picker can open.
    let mut pair = std::mem::take(&mut session.displays);
    let teacher = NativeWindow::get(
        &app.get_webview_window("main")
            .ok_or("Das Lehrerfenster fehlt.")?,
    )?;
    let room = NativeWindow::get(
        &app.get_webview_window("room-canvas")
            .ok_or("Das Raumfenster wurde geschlossen.")?,
    )?;
    let question = picker_text(&app, "Wo soll die Klasse Room sehen?");
    let cancel = picker_text(&app, "Abbrechen");
    let result = unsafe {
        // The display picker may swap the desk and the board or restore the old pair.
        room_connect_board(room.0, 0, screens_changed);
        room_current_route(teacher.0, room.0, &mut pair);
        check(room_choose_displays(
            teacher.0,
            room.0,
            question.as_ptr(),
            cancel.as_ptr(),
            &mut pair,
        ))
    };
    session.displays = pair;
    if pair.target != 0 {
        unsafe { room_connect_board(room.0, pair.target, screens_changed) };
    }
    log_display(&app, if result.is_err() { "choice.failed" } else { "choice.finished" }, started.elapsed());
    Ok(RoomDisplayReply::Choice {
        paired: pair.target != 0,
        error: result.err(),
    })
}

fn transition_state(
    app: AppHandle,
    channel: String,
    action: Action,
    selection: Option<[String; 2]>,
) -> Result<bool, String> {
    if action == Action::Reserve {
        STARTS.reserve(&channel);
        return Ok(true);
    }
    if matches!(
        action,
        Action::Close | Action::Abort | Action::CloseAndMirror
    ) {
        STARTS.cancel(&channel);
    }
    let mut slot = SESSION.lock().map_err(|_| "Room ist nicht verfügbar.")?;
    if action == Action::Start {
        return STARTS.run(&channel, |cancelled| {
            let session = slot.get_or_insert_with(Session::default);
            if session
                .window
                .as_ref()
                .is_some_and(|w| w.0.lock().unwrap().destroyed)
            {
                session.window = None;
            }
            let teacher = app
                .get_webview_window("main")
                .ok_or("Das Lehrerfenster fehlt.")?;
            let teacher = NativeWindow::get(&teacher)?;
            session.channel = channel.clone();
            session.phase = Phase::Starting;
            session.closed_for_mirroring = false;
            let mut pair = Displays::default();
            let question = picker_text(&app, "Wo soll die Klasse Room sehen?");
            let cancel = picker_text(&app, "Abbrechen");
            let started = std::time::Instant::now();
            let mut deadline = 0.0;
            let start = (|| {
                let prepared = unsafe {
                    let no_display = picker_text(&app, "Kein zweiter Bildschirm erkannt");
                    let open_window = picker_text(&app, "Als neues Fenster öffnen");
                    check(room_prepare_start(
                        teacher.0,
                        question.as_ptr(),
                        cancel.as_ptr(),
                        no_display.as_ptr(),
                        open_window.as_ptr(),
                        &mut pair,
                        &mut deadline,
                    ))
                };
                if pair.selection_cancelled {
                    return Err(prepared.err().unwrap_or_else(|| "Bildschirmauswahl abgebrochen.".into()));
                }
                if cancelled.load(std::sync::atomic::Ordering::Acquire) {
                    return Err("Room-Start wurde beendet.".into());
                }
                let reason = if prepared.is_err() { "prepare.failed" }
                    else if pair.target == 0 { "prepare.no_target" }
                    else { "prepare.paired" };
                log_display(&app, reason, started.elapsed());
                let room = open(&app, &channel, session)?;
                let window = NativeWindow::get(&room)?;
                let placement = prepared.and_then(|_| {
                    let result = unsafe { check(room_place_start(window.0, pair, deadline)) };
                    if result.is_err() {
                        log_display(&app, "placement.failed", started.elapsed());
                    }
                    result
                });
                session.place_start(pair.target, placement, || unsafe {
                    check(room_place_manual(window.0))
                })
            })();
            session.displays = pair;
            if let Err(error) = start {
                close(&app, session, false)?;
                session.restore_start_displays(|pair| unsafe { check(room_restore_displays(pair)) })?;
                return Err(error);
            }
            start
        });
    }
    if matches!(action, Action::Confirm | Action::CloseAndMirror)
        && !slot.as_ref().is_some_and(|s| s.channel == channel) {
        return Err("Die Raumansicht ist nicht mehr aktiv.".into());
    }
    let Some(session) = slot.as_mut() else {
        return Ok(false);
    };
    if session.channel != channel {
        return Ok(false);
    }
    match action {
        Action::IsOpen => {
            return Ok(session
                .window
                .as_ref()
                .is_some_and(|w| !w.0.lock().unwrap().destroyed))
        }
        Action::BoardSettings => {
            if !session.paired() {
                return Ok(false);
            }
            let Some(window) = app.get_webview_window("room-canvas") else {
                return Ok(false);
            };
            let room = NativeWindow::get(&window)?;
            return Ok(unsafe { room_open_board_settings(room.0) });
        }
        Action::Recover => {
            return session.recover(
                |pair| unsafe { room_pair_missing(pair) },
                || {
                    let room = app.get_webview_window("room-canvas").ok_or("Das Raumfenster fehlt.")?;
                    let window = NativeWindow::get(&room)?;
                    unsafe {
                        room_connect_board(window.0, 0, screens_changed);
                        check(room_recover_window(window.0))
                    }
                },
            );
        }
        Action::Show => {
            if let Some(room) = app.get_webview_window("room-canvas") {
                room.unminimize()
                    .and_then(|_| room.show())
                    .and_then(|_| room.set_focus())
                    .map_err(|e| e.to_string())?;
            }
        }
        Action::Confirm => {
            if session.confirmed() {
                return Ok(session.paired());
            }
            if !session.window.as_ref().is_some_and(|w| !w.0.lock().unwrap().destroyed) {
                return Err("Das Raumfenster wurde geschlossen.".into());
            }
            let main = NativeWindow::get(
                &app.get_webview_window("main").ok_or("Das Lehrerfenster fehlt.")?,
            )?;
            let room = NativeWindow::get(
                &app.get_webview_window("room-canvas").ok_or("Das Raumfenster wurde geschlossen.")?,
            )?;
            let verified = session.phase == Phase::Starting && unsafe {
                room_start_devices_unchanged(session.displays)
                    && room_verify_displays(main.0, room.0, session.displays)
            };
            let paired = session.finish_start(verified, || unsafe { check(room_recover_window(room.0)) })?;
            if paired {
                unsafe { room_remember_displays(session.displays) };
                unsafe { room_connect_board(room.0, session.displays.target, screens_changed) };
            }
            return Ok(paired);
        }
        Action::Close | Action::Abort | Action::CloseAndMirror => {
            if action == Action::CloseAndMirror {
                if !session.paired() {
                    return Err("Es gibt kein bestätigtes Ziel für die Spiegelung.".into());
                }
                if !session.closed_for_mirroring {
                    let still_open = session.window.as_ref().is_some_and(|w| !w.0.lock().unwrap().destroyed);
                    if still_open {
                        let main = NativeWindow::get(&app.get_webview_window("main").ok_or("Das Lehrerfenster fehlt.")?)?;
                        let room = NativeWindow::get(&app.get_webview_window("room-canvas").ok_or("Das Raumfenster fehlt.")?)?;
                        let mut route = session.displays;
                        if !unsafe { room_current_route(main.0, room.0, &mut route) } ||
                            !selection.as_ref().is_some_and(|ids| ids == &mirror_ids(route)) {
                            return Err("Die Bildschirmzuordnung hat sich geändert. Bitte die Spiegelrichtung erneut prüfen.".into());
                        }
                        session.displays = route;
                    }
                    session.closed_for_mirroring = close(&app, session, true)?;
                }
                if !session.closed_for_mirroring {
                    return Err("Das Raumfenster wurde bereits gewöhnlich geschlossen.".into());
                }
                unsafe {
                    check(room_mirror_displays(session.displays))?;
                }
            } else {
                close(&app, session, false)?;
                if action == Action::Abort && !session.confirmed() {
                    session.restore_start_displays(|pair| unsafe {
                        check(room_restore_displays(pair))
                    })?;
                }
            }
            *slot = None;
        }
        _ => unreachable!(),
    }
    Ok(false)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::{
        atomic::{AtomicUsize, Ordering},
        Barrier,
    };

    #[test]
    fn local_diagnostics_restart_at_the_size_limit() {
        let dir = std::env::temp_dir().join(format!("room-log-test-{}", std::process::id()));
        std::fs::create_dir(&dir).unwrap();
        let path = dir.join("tafelraum-room.log");
        write_display_log(&dir, "start.manual", Duration::from_millis(42));
        let line = std::fs::read_to_string(&path).unwrap();
        assert!(line.ends_with(" start.manual 42ms\n"));
        assert_eq!(line.split_whitespace().count(), 3);
        std::fs::write(&path, vec![0; 65536]).unwrap();
        write_display_log(&dir, "frame.manual", Duration::ZERO);
        assert!(std::fs::metadata(&path).unwrap().len() < 100);
        std::fs::remove_file(path).unwrap();
        std::fs::remove_dir(dir).unwrap();
    }

    #[test]
    fn recovery_rechecks_the_current_pair_and_never_ends_the_session() {
        let mut session = Session::default();
        session.displays.target = 9;
        assert!(!session.recover(|_| true, || panic!("still starting")).unwrap());
        session.phase = Phase::Ready;
        assert!(!session.recover(|_| false, || panic!("reconnected")).unwrap());
        assert!(session.paired());
        assert!(session.recover(|p| p.target == 9, || Ok(())).unwrap());
        assert!(session.confirmed() && !session.paired());
        assert!(!session.recover(|_| true, || panic!("already manual")).unwrap());
        session.displays.target = 10;
        assert!(session.recover(|_| true, || Err("fullscreen".into())).is_err());
        assert!(session.confirmed() && !session.paired());
    }

    #[test]
    fn manual_start_discards_route_only_after_successful_fallback() {
        let mut session = Session::default();
        session.displays.target = 7;
        session.displays.changed_mirroring = true;
        session.displays.remember_target = true;
        assert!(session.finish_start(false, || Err("fullscreen".into())).is_err());
        assert!(!session.confirmed());
        assert!(session.displays.changed_mirroring);
        assert!(!session.finish_start(false, || Ok(())).unwrap());
        assert!(session.confirmed());
        assert_eq!(session.displays.target, 0);
        assert!(!session.displays.remember_target);
    }

    #[test]
    fn start_places_once_and_only_confirms_a_verified_pair() {
        let mut session = Session::default();
        assert!(session.place_start(7, Ok(()), || panic!("automatic")).unwrap());
        session.displays.target = 7;
        assert!(session.finish_start(true, || panic!("verified")).unwrap());
        assert_eq!(session.displays.target, 7);

        for (target, result) in [(0, Ok(())), (8, Err("fullscreen".into()))] {
            let mut placed = false;
            assert!(!session.place_start(target, result, || {
                placed = true;
                Ok(())
            }).unwrap());
            assert!(placed);
            session.displays.target = target;
            assert!(!session.finish_start(false, || panic!("already placed")).unwrap());
            assert!(!session.paired());
        }
    }

    #[test]
    fn cancelled_prepared_start_restores_mirroring_without_a_window() {
        let gate = StartGate::default();
        gate.reserve("room");
        let restored = std::cell::Cell::new(0);
        let mut session = Session::default();
        gate.run("room", |cancelled| {
            session.displays.changed_mirroring = true;
            gate.cancel("room");
            assert!(cancelled.load(Ordering::Acquire));

            let restore = |pair: Displays| {
                assert!(pair.changed_mirroring);
                restored.set(restored.get() + 1);
                Ok(())
            };
            session.restore_start_displays(restore)?;
            // A queued Abort sees the same session after the start worker releases it.
            session.restore_start_displays(restore)?;
            assert_eq!(restored.get(), 1);
            Ok(())
        })
        .unwrap();
    }

    #[test]
    fn start_restore_waits_for_window_destruction_and_can_retry_on_error() {
        let window = Arc::new((Mutex::new(Lifetime::default()), Condvar::new()));
        let mut session = Session {
            displays: Displays {
                changed_mirroring: true,
                ..Displays::default()
            },
            window: Some(window.clone()),
            ..Session::default()
        };

        session
            .restore_start_displays(|_| panic!("Room window is still open"))
            .unwrap();
        window.0.lock().unwrap().destroyed = true;
        assert!(session
            .restore_start_displays(|_| Err("Quartz error".into()))
            .is_err());
        let mut restored = false;
        session
            .restore_start_displays(|pair| {
                assert!(pair.changed_mirroring);
                restored = true;
                Ok(())
            })
            .unwrap();
        assert!(restored);
    }

    #[test]
    fn stopped_channel_cannot_enter_native_start_after_worker_barrier() {
        let gate = StartGate::default();
        let entered = Barrier::new(2);
        let release = Barrier::new(2);
        let opened = AtomicUsize::new(0);
        gate.reserve("old");
        std::thread::scope(|scope| {
            let worker = scope.spawn(|| {
                entered.wait();
                release.wait();
                gate.run("old", |_| {
                    opened.fetch_add(1, Ordering::SeqCst);
                    Ok(())
                })
            });
            entered.wait();
            gate.cancel("old");
            release.wait();
            assert!(worker.join().unwrap().is_err());
        });
        assert_eq!(opened.load(Ordering::SeqCst), 0);
        gate.reserve("new");
        gate.cancel("old");
        assert!(gate.run("new", |_| Ok(())).is_ok());
        assert!(gate.run("old", |_| Ok(())).is_err());
    }
}
