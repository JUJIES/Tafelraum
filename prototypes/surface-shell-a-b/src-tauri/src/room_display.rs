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
    fn room_display_inventory(teacher: *mut c_void, changed: extern "C" fn()) -> *mut c_char;
    fn room_prepare_selected(
        teacher: *mut c_void,
        choose: bool,
        question: *const c_char,
        cancel: *const c_char,
        expected: *const c_char,
        selected: *const c_char,
        displays: *mut Displays,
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
    fn room_place_display(room: *mut c_void, displays: Displays) -> *mut c_char;
    fn room_finish_fullscreen(room: *mut c_void);
    fn room_verify_displays(teacher: *mut c_void, room: *mut c_void, displays: Displays) -> bool;
    fn room_mirror_leader(displays: Displays) -> u32;
    fn room_mirror_displays(displays: Displays) -> *mut c_char;
    fn room_restore_displays(displays: Displays) -> *mut c_char;
    fn room_retain_window(window: *mut c_void) -> *mut c_void;
    fn room_release_window(window: *mut c_void);
    fn free(memory: *mut c_void);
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
#[derive(Default)]
struct Session {
    channel: String,
    displays: Displays,
    last_confirmed_pair: Displays,
    window: Option<Arc<(Mutex<Lifetime>, Condvar)>>,
    confirmed: bool,
    closed_for_mirroring: bool,
}
static SESSION: Mutex<Option<Session>> = Mutex::new(None);

impl Session {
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
#[derive(Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum Action {
    Reserve,
    IsOpen,
    Start,
    Choose,
    BoardSettings,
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
    if let Some(session) = slot.as_ref().filter(|s| s.confirmed && s.displays.target != 0) {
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
        .filter(|s| s.confirmed && unsafe { room_pair_missing(s.last_confirmed_pair) })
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
    if action != Action::Choose {
        return transition_state(app, channel, action, selection).map(RoomDisplayReply::State);
    }
    let mut slot = SESSION.lock().map_err(|_| "Room ist nicht verfügbar.")?;
    let session = slot
        .as_mut()
        .filter(|s| s.channel == channel && s.confirmed)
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
        session.last_confirmed_pair = pair;
        unsafe { room_connect_board(room.0, pair.target, screens_changed) };
    }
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
            session.confirmed = false;
            session.closed_for_mirroring = false;
            let mut pair = Displays::default();
            let question = picker_text(&app, "Wo soll die Klasse Room sehen?");
            let cancel = picker_text(&app, "Abbrechen");
            let start = (|| {
                unsafe {
                    let [key, id] = selection.unwrap_or_default();
                    let key =
                        std::ffi::CString::new(key).map_err(|_| "Ungültige Bildschirmwahl.")?;
                    let id = std::ffi::CString::new(id).map_err(|_| "Ungültige Bildschirmwahl.")?;
                    check(room_prepare_selected(
                        teacher.0,
                        false,
                        question.as_ptr(),
                        cancel.as_ptr(),
                        key.as_ptr(),
                        id.as_ptr(),
                        &mut pair,
                    ))?;
                }
                if cancelled.load(std::sync::atomic::Ordering::Acquire) {
                    return Err("Room-Start wurde beendet.".into());
                }
                let room = open(&app, &channel, session)?;
                let window = NativeWindow::get(&room)?;
                unsafe {
                    check(room_place_display(window.0, pair))?;
                }
                Ok(pair.target != 0)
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
            if !session.confirmed || session.displays.target == 0 {
                return Ok(false);
            }
            let Some(window) = app.get_webview_window("room-canvas") else {
                return Ok(false);
            };
            let room = NativeWindow::get(&window)?;
            return Ok(unsafe { room_open_board_settings(room.0) });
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
            if let Some(window) = &session.window {
                if window.0.lock().unwrap().destroyed {
                    return Ok(false);
                }
                let main = app
                    .get_webview_window("main")
                    .ok_or("Das Lehrerfenster fehlt.")?;
                let room = app
                    .get_webview_window("room-canvas")
                    .ok_or("Das Raumfenster wurde geschlossen.")?;
                let main = NativeWindow::get(&main)?;
                let room = NativeWindow::get(&room)?;
                session.confirmed =
                    unsafe { room_start_devices_unchanged(session.displays) && room_verify_displays(main.0, room.0, session.displays) };
                if session.confirmed {
                    session.last_confirmed_pair = session.displays;
                    unsafe { room_remember_displays(session.displays) };
                    unsafe { room_connect_board(room.0, session.displays.target, screens_changed) };
                } else {
                    return Err(
                        "Die bestätigte Bildschirmzuordnung ist nicht mehr verfügbar.".into(),
                    );
                }
            }
            return Ok(session.confirmed);
        }
        Action::Close | Action::Abort | Action::CloseAndMirror => {
            if action == Action::CloseAndMirror {
                if !session.confirmed || session.displays.target == 0 {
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
                if action == Action::Abort && !session.confirmed {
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
