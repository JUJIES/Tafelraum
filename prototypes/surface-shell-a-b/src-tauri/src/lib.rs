use std::{
    fs::{self, File},
    io::Write,
    sync::{
        atomic::{AtomicU8, Ordering},
        Mutex,
    },
    time::Instant,
};
#[cfg(not(debug_assertions))]
use std::{
    io::{BufRead, BufReader},
    process::{Command, Stdio},
    time::Duration,
};
use tauri::{
    menu::{MenuBuilder, MenuItem, MenuItemBuilder, SubmenuBuilder},
    AppHandle, Emitter, Manager, RunEvent, WebviewUrl, WebviewWindowBuilder, Wry,
};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};
use tauri_plugin_updater::{Update, UpdaterExt};
use url::Url;
#[cfg(target_os = "macos")]
mod archive_backup;
#[cfg(target_os = "macos")]
mod archives;
mod lesson_package;
mod lesson_open;
mod ui_language;
use ui_language::{UiLanguage, set_ui_language};
mod persistence_exit;
use persistence_exit::{PersistenceExit, confirm_desktop_persistence};

#[cfg(target_os = "macos")]
mod room_fullscreen;
#[cfg(target_os = "macos")]
mod room_display;

mod desktop_print;
mod chat_audio;
mod canvas_snapshot;

mod system_open;
mod system_version;
use system_version::operating_system;
mod teacher_ai;
mod approved_app;
mod desktop_release;
use desktop_release::DesktopRelease;

// Only the calling teacher window may change its own page zoom.
#[tauri::command]
async fn set_interface_zoom(window: tauri::WebviewWindow, percent: u16) -> Result<(), String> {
    if window.label() != "main" || !(75..=200).contains(&percent) {
        return Err("Invalid teacher window zoom".into());
    }
    window.set_zoom(f64::from(percent) / 100.0).map_err(|error| error.to_string())
}

fn official_updates_enabled(app: &AppHandle) -> bool {
    app.state::<DesktopRelease>().updates_enabled()
}

#[cfg(target_os = "macos")]
fn install_chat_dictation(app: &tauri::App) -> tauri::Result<()> {
    let release = app.state::<DesktopRelease>();
    if !release.supports_teacher_chat() {
        return Ok(());
    }
    let Some(window) = app.get_webview_window("main") else {
        return Ok(());
    };
    extern "C" {
        fn tafelraum_install_chat_dictation(
            view: *mut std::ffi::c_void,
            script: *const std::ffi::c_char,
            port: u16,
        );
    }
    let port = release.port;
    window.with_webview(move |webview| {
        // Wry supplies a live WKWebView on the main thread.
        let script = concat!(include_str!("chat_dictation.js"), "\0");
        unsafe { tafelraum_install_chat_dictation(webview.inner(), script.as_ptr().cast(), port) };
    })
}

mod server_process;
use server_process::ServerProcess;
#[cfg(not(debug_assertions))]
use server_process::{RunningServer, StartStatus};

struct UpdateMenuItem(MenuItem<Wry>);

const UPDATE_IDLE: u8 = 0;
const UPDATE_CHECKING: u8 = 1;
const UPDATE_AWAITING_CONFIRMATION: u8 = 2;
const UPDATE_INSTALLING: u8 = 3;
#[cfg(not(debug_assertions))]
const AUTOMATIC_UPDATE_INTERVAL: Duration = Duration::from_secs(6 * 60 * 60);

struct UpdateState {
    phase: AtomicU8,
    last_check: Mutex<Option<Instant>>,
    available_update: Mutex<Option<Update>>,
}

#[derive(Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct UpdateOverview {
    current_version: String,
    operating_system: &'static str,
    available_version: Option<String>,
    phase: &'static str,
    update_channel: &'static str,
    updates_enabled: bool,
}

impl UpdateState {
    fn new() -> Self {
        Self {
            phase: AtomicU8::new(UPDATE_IDLE),
            last_check: Mutex::new(None),
            available_update: Mutex::new(None),
        }
    }

    fn begin_check(&self) -> bool {
        if self
            .phase
            .compare_exchange(
                UPDATE_IDLE,
                UPDATE_CHECKING,
                Ordering::AcqRel,
                Ordering::Relaxed,
            )
            .is_err()
        {
            return false;
        }
        if let Ok(mut last_check) = self.last_check.lock() {
            *last_check = Some(Instant::now());
        }
        true
    }

    fn set_phase(&self, phase: u8) {
        self.phase.store(phase, Ordering::Release);
    }

    fn set_available_update(&self, update: Option<Update>) {
        if let Ok(mut available_version) = self.available_update.lock() {
            *available_version = update;
        }
    }

    fn overview(&self, app: &AppHandle) -> UpdateOverview {
        let phase = match self.phase.load(Ordering::Acquire) {
            UPDATE_CHECKING => "checking",
            UPDATE_AWAITING_CONFIRMATION => "awaitingConfirmation",
            UPDATE_INSTALLING => "installing",
            _ => "idle",
        };
        let release = app.state::<DesktopRelease>();
        UpdateOverview {
            current_version: app.package_info().version.to_string(),
            operating_system: operating_system(),
            available_version: self
                .available_update
                .lock()
                .ok()
                .and_then(|entry| entry.as_ref().map(|update| update.version.clone())),
            phase,
            update_channel: release.channel,
            updates_enabled: release.updates_enabled(),
        }
    }

    #[cfg(not(debug_assertions))]
    fn should_check_automatically(&self) -> bool {
        if self.phase.load(Ordering::Acquire) != UPDATE_IDLE {
            return false;
        }
        self.last_check
            .lock()
            .map(|last_check| {
                last_check
                    .map(|last_check| last_check.elapsed() >= AUTOMATIC_UPDATE_INTERVAL)
                    .unwrap_or(true)
            })
            .unwrap_or(false)
    }
}

fn emit_update_overview(app: &AppHandle) {
    let overview = app.state::<UpdateState>().overview(app);
    let _ = app.emit("tafelraum-update-overview", overview);
}

fn log_update(app: &AppHandle, message: impl AsRef<str>) {
    let Ok(log_dir) = app.path().app_log_dir() else {
        return;
    };
    if fs::create_dir_all(&log_dir).is_err() {
        return;
    }
    let Ok(mut file) = File::options()
        .create(true)
        .append(true)
        .open(log_dir.join("tafelraum-updater.log"))
    else {
        return;
    };
    let _ = writeln!(file, "{}", message.as_ref());
}

fn show_message(app: &AppHandle, title: &str, message: impl Into<String>, kind: MessageDialogKind) {
    let dialog = app
        .dialog()
        .message(ui_language::translate(app, &message.into()))
        .title(ui_language::translate(app, title))
        .kind(kind)
        .buttons(MessageDialogButtons::Ok);
    let dialog = if let Some(window) = app.get_webview_window("main") {
        dialog.parent(&window)
    } else {
        dialog
    };
    dialog.show(|_| {});
}

fn set_update_menu(app: &AppHandle, text: impl AsRef<str>, enabled: bool) {
    if let Some(item) = app.try_state::<UpdateMenuItem>() {
        if let Ok(mut label) = app.state::<UiLanguage>().update_label.lock() { *label = Some(text.as_ref().into()); }
        let _ = item.0.set_text(ui_language::translate(app, text.as_ref()));
        let _ = item.0.set_enabled(enabled);
    }
}

fn available_update_label(version: &str) -> String {
    format!("Update {version} verfügbar …")
}

fn check_for_updates(app: AppHandle, manual: bool) {
    if !official_updates_enabled(&app) { return; }
    log_update(&app, format!("Updateprüfung gestartet (manuell={manual})."));
    let update_state = app.state::<UpdateState>();
    if !update_state.begin_check() {
        log_update(&app, "Updateprüfung läuft bereits.");
        return;
    }
    set_update_menu(&app, "Suche nach Updates …", false);
    emit_update_overview(&app);
    tauri::async_runtime::spawn(async move {
        let updater = app.updater_builder();
        #[cfg(windows)]
        let updater = {
            let exit_app = app.clone();
            updater.on_before_exit(move || {
                // Windows updater calls process::exit; RunEvent::Exit is skipped.
                // The canonical persistence flush still happens before install.
                stop_local_server(&exit_app);
                log_update(&exit_app, "Windows-Update: eigener lokaler Dienst beendet.");
                // Keep windows/resources alive if ShellExecute fails. A successful
                // handoff exits the process; failure below restarts only our server.
            })
        };
        let result = match updater.build() {
            Ok(updater) => updater.check().await.map_err(|error| error.to_string()),
            Err(error) => Err(error.to_string()),
        };
        match result {
            Ok(Some(update)) => {
                let version = update.version.clone();
                app.state::<UpdateState>()
                    .set_available_update(Some(update.clone()));
                log_update(&app, format!("Update {version} gefunden."));
                if !manual {
                    app.state::<UpdateState>().set_phase(UPDATE_IDLE);
                    set_update_menu(&app, available_update_label(&version), true);
                    emit_update_overview(&app);
                    log_update(&app, "Update steht zur Bestätigung im Lehrerfenster bereit.");
                    return;
                }
                app.state::<UpdateState>().set_phase(UPDATE_AWAITING_CONFIRMATION);
                confirm_update(app, update);
            }
            Ok(None) => {
                log_update(&app, "Kein Update gefunden.");
                app.state::<UpdateState>().set_phase(UPDATE_IDLE);
                app.state::<UpdateState>().set_available_update(None);
                set_update_menu(&app, "Nach Updates suchen …", true);
                emit_update_overview(&app);
                if manual {
                    show_message(
                        &app,
                        "Keine Aktualisierung",
                        "Tafelraum ist auf dem neuesten Stand.",
                        MessageDialogKind::Info,
                    );
                }
            }
            Err(error) => {
                log_update(&app, format!("Updateprüfung fehlgeschlagen: {error}"));
                app.state::<UpdateState>().set_phase(UPDATE_IDLE);
                set_update_menu(&app, "Nach Updates suchen …", true);
                emit_update_overview(&app);
                if manual {
                    show_message(
                        &app,
                        "Updateprüfung nicht möglich",
                        format!("Tafelraum konnte gerade nicht nach Updates suchen: {error}"),
                        MessageDialogKind::Error,
                    );
                }
            }
        }
    });
}

fn confirm_update(app: AppHandle, update: Update) {
    let version = update.version.clone();
    set_update_menu(&app, available_update_label(&version), false);
    emit_update_overview(&app);
    let message = ui_language::translate(&app, "Tafelraum {0} ist verfügbar. Möchtest du das Update installieren und Tafelraum neu starten?").replace("{0}", &version);
    let install_app = app.clone();
    let dialog = app
        .dialog()
        .message(message)
        .title(ui_language::translate(&app, "Tafelraum aktualisieren"))
        .kind(MessageDialogKind::Info)
        .buttons(MessageDialogButtons::OkCancelCustom(
            ui_language::translate(&app, "Installieren (empfohlen)"),
            ui_language::translate(&app, "Später"),
        ));
    let dialog = if let Some(window) = app.get_webview_window("main") {
        dialog.parent(&window)
    } else {
        dialog
    };
    dialog.show(move |accepted| {
        log_update(
            &install_app,
            format!("Updatedialog beantwortet (installieren={accepted})."),
        );
        if !accepted {
            install_app.state::<UpdateState>().set_phase(UPDATE_IDLE);
            set_update_menu(&install_app, available_update_label(&version), true);
            emit_update_overview(&install_app);
            return;
        }
        install_app
            .state::<UpdateState>()
            .set_phase(UPDATE_INSTALLING);
        set_update_menu(&install_app, "Update wird installiert …", false);
        emit_update_overview(&install_app);
        tauri::async_runtime::spawn(async move {
            log_update(&install_app, "Updatedownload gestartet.");
            let mut owns_persistence = false;
            #[cfg(target_os = "macos")]
            let mut update_lease=None;
            let install_result: Result<(), String> = async {
                let bytes = update.download(|_, _| {}, || {}).await.map_err(|e| e.to_string())?;
                if install_app.state::<PersistenceExit>().busy.swap(true, Ordering::SeqCst) {
                    return Err("Ein Speicherabschluss läuft bereits.".into());
                }
                owns_persistence = true;
                #[cfg(target_os = "macos")]
                if install_app.try_state::<archives::Active>().is_some_and(|active|active.0==archives::RECOVERY){
                    return Err("Bitte zunächst ein Unterrichtsarchiv öffnen.".into())
                }
                persistence_exit::flush(&install_app).await?;
                #[cfg(target_os = "macos")]
                if let Some(key)=install_app.try_state::<lesson_open::ServiceKey>() {
                    let port=install_app.state::<DesktopRelease>().port;
                    update_lease=Some(archive_backup::acquire(port,&key).map_err(|_|"Archiv wird noch gespeichert.")?);
                }
                let result = update.install(bytes).map_err(|e| e.to_string());
                #[cfg(not(debug_assertions))]
                if cfg!(windows) {
                    if let Err(error) = result {
                        return Err(recover_after_install_failure(&install_app, error).await);
                    }
                }
                result
            }.await;
            if let Err(error) = install_result {
                #[cfg(target_os = "macos")]
                drop(update_lease);
                if owns_persistence {
                    persistence_exit::release(&install_app);
                    install_app.state::<PersistenceExit>().busy.store(false, Ordering::SeqCst);
                }
                log_update(
                    &install_app,
                    format!("Updateinstallation fehlgeschlagen: {error}"),
                );
                install_app.state::<UpdateState>().set_phase(UPDATE_IDLE);
                set_update_menu(&install_app, available_update_label(&version), true);
                emit_update_overview(&install_app);
                show_message(
                    &install_app,
                    "Update nicht installiert",
                    format!("Tafelraum konnte nicht aktualisiert werden: {error}"),
                    MessageDialogKind::Error,
                );
                return;
            }
            log_update(&install_app, "Update installiert; App wird neu gestartet.");
            install_app.state::<PersistenceExit>().approved.store(true, Ordering::SeqCst);
            #[cfg(target_os = "macos")]
            if update_lease.is_some(){stop_local_server(&install_app);}
            install_app.restart();
        });
    });
}

#[tauri::command]
fn desktop_update_overview(app: AppHandle) -> UpdateOverview {
    app.state::<UpdateState>().overview(&app)
}

#[tauri::command]
fn request_desktop_update_check(window: tauri::WebviewWindow, app: AppHandle, available_version: Option<String>) {
    if !official_updates_enabled(&app) || window.label() != "main" { return; }
    let Some(version) = available_version else { check_for_updates(app, true); return; };
    let state = app.state::<UpdateState>();
    let update = state.available_update.lock().ok().and_then(|entry| entry.clone());
    if let Some(update) = update.filter(|update| update.version == version) {
        if state.phase.compare_exchange(UPDATE_IDLE, UPDATE_AWAITING_CONFIRMATION, Ordering::AcqRel, Ordering::Relaxed).is_ok() {
            confirm_update(app, update);
        }
    }
}

// WKWebView hides the pointer after a handled keydown. Clear only that
// transient flag. WebKit still owns the cursor shape and the hide/show stack.
#[tauri::command]
fn restore_pan_cursor(window: tauri::WebviewWindow) {
    #[cfg(target_os = "macos")]
    if window.label() == "main" {
        let teacher = window.clone();
        let _ = window.run_on_main_thread(move || {
            if teacher.is_focused().unwrap_or(false) {
                objc2_app_kit::NSCursor::setHiddenUntilMouseMoves(false);
            }
        });
    }
    #[cfg(not(target_os = "macos"))]
    let _ = window;
}

fn feedback_email_url(window: &str, version: &str, system: &str) -> Result<String, String> {
    if window != "main" {
        return Err("Nur die Lehreransicht kann eine Feedback-E-Mail öffnen.".into());
    }
    let subject = format!("Tafelraum Feedback {version} ({system})");
    let encoded = url::form_urlencoded::byte_serialize(subject.as_bytes()).collect::<String>().replace('+', "%20");
    Ok(format!("mailto:mail@jujies.app?subject={encoded}"))
}

#[tauri::command]
fn open_feedback_email(window: tauri::WebviewWindow, app: AppHandle) -> Result<(), String> {
    let url = feedback_email_url(window.label(), &app.package_info().version.to_string(), operating_system())?;
    system_open::open(std::ffi::OsStr::new(&url))
}

#[tauri::command]
fn open_external_web_url(url: String) -> Result<(), String> {
    let parsed = validate_external_web_url(&url)?;
    system_open::open(std::ffi::OsStr::new(parsed.as_str()))?;
    Ok(())
}

#[derive(serde::Serialize)]
#[serde(untagged)]
enum RoomDisplayReply {
    State(bool),
    Choice { paired: bool, error: Option<String> },
}

#[tauri::command]
async fn room_display_inventory(window: tauri::WebviewWindow, app: AppHandle) -> Result<serde_json::Value, String> {
    if window.label() != "main" { return Err("Nur die Lehreransicht steuert die Displays.".into()); }
    #[cfg(target_os = "macos")]
    return tauri::async_runtime::spawn_blocking(move || room_display::inventory(app))
        .await.map_err(|error| error.to_string())?;
    #[cfg(not(target_os = "macos"))]
    { let _ = app; Err("Displaysteuerung ist nur auf dem Mac verfügbar.".into()) }
}

#[tauri::command]
async fn room_display_transition(window: tauri::WebviewWindow, app: AppHandle, channel: String, action: String, selection: Option<[String; 2]>) -> Result<RoomDisplayReply, String> {
    if window.label() != "main" { return Err("Nur die Lehreransicht steuert die Displays.".into()); }
    #[cfg(target_os = "macos")]
    {
        room_url(&app, &channel)?;
        let action = serde_json::from_value(serde_json::Value::String(action)).map_err(|_| "Ungültige Displayaktion.")?;
        tauri::async_runtime::spawn_blocking(move || room_display::transition(app, channel, action, selection))
            .await.map_err(|e| e.to_string())?
    }
    #[cfg(not(target_os = "macos"))]
    { let _ = (app, channel, action, selection); Err("Displaysteuerung ist nur auf dem Mac verfügbar.".into()) }
}

fn desktop_origin(app: &AppHandle) -> Result<String, String> {
    #[cfg(debug_assertions)]
    let base = app.config().build.dev_url.as_ref().map(|url| url.origin().ascii_serialization())
        .ok_or("Die Entwicklungsadresse fehlt.")?;
    #[cfg(not(debug_assertions))]
    let base = format!("http://127.0.0.1:{}", app.state::<DesktopRelease>().port);
    Ok(base)
}

fn room_url(app: &AppHandle, channel: &str) -> Result<Url, String> {
    if channel.len() != 36 || !channel.chars().all(|c| c.is_ascii_hexdigit() || c == '-') {
        return Err("Ungültige Raumansicht.".into());
    }
    let base = desktop_origin(app)?;
    Url::parse(&format!("{base}/room.html?channel={channel}"))
        .map_err(|error| error.to_string())
}

#[tauri::command]
// WebView2 creation must not block a synchronous command on Windows.
async fn open_room_canvas(app: AppHandle, channel: String) -> Result<(), String> {
    let url = room_url(&app, &channel)?;
    if let Some(window) = app.get_webview_window("room-canvas") {
        if window.url().ok().as_ref() != Some(&url) {
            window.navigate(url).map_err(|error| error.to_string())?;
        }
        window.show().map_err(|error| error.to_string())?;
        window.unminimize().map_err(|error| error.to_string())?;
        window.set_focus().map_err(|error| error.to_string())?;
        return Ok(());
    }
    // Only choose a display automatically when the main window has one unambiguous alternative.
    let target_monitor = app.get_webview_window("main").and_then(|main| {
        let current = main.current_monitor().ok()??;
        let monitors = main.available_monitors().ok()?;
        if monitors.len() != 2 {
            return None;
        }
        monitors
            .into_iter()
            .find(|monitor| monitor.position() != current.position())
    });
    let mut builder = WebviewWindowBuilder::new(&app, "room-canvas", WebviewUrl::External(url))
        .title("Room Canvas")
        .inner_size(1280.0, 800.0)
        .min_inner_size(640.0, 400.0);
    if let Some(monitor) = &target_monitor {
        let position = monitor.position().to_logical::<f64>(monitor.scale_factor());
        builder = builder.position(position.x + 48.0, position.y + 48.0);
    }
    #[cfg(target_os = "macos")]
    let builder = builder.initialization_script(
        "if (window === window.top && location.pathname === '/room.html') window.__TAFELRAUM_ROOM_DENSITY__ = 2;",
    );
    let window = builder
        .build()
        .map_err(|error| format!("Room Canvas konnte nicht geöffnet werden: {error}"))?;
    #[cfg(target_os = "macos")]
    {
        // Match the fixed logical viewport in room-surface.ts for the lifetime
        // of this window. Never change magnification during a pointer gesture.
        if let Err(error) = window.set_zoom(2.0) {
            let _ = window.destroy();
            return Err(format!("Room Canvas Zoom: {error}"));
        }
        room_fullscreen::install(&window)?;
    }
    // Only enter fullscreen on the intended display. A disconnected target
    // or a rejected fullscreen request leaves Room movable on the primary.
    let placed = target_monitor.as_ref().is_some_and(|target| {
        window.current_monitor().ok().flatten().is_some_and(|current| {
            current.position() == target.position() && window.set_fullscreen(true).is_ok()
        })
    });
    if !placed {
        if let Ok(Some(primary)) = window.primary_monitor() {
            let origin = primary.work_area().position;
            if let Err(error) = window.set_position(tauri::PhysicalPosition::new(origin.x + 48, origin.y + 48)) {
                eprintln!("Room konnte nicht auf dem Hauptbildschirm platziert werden: {error}");
            }
        }
    }
    Ok(())
}

#[tauri::command]
fn close_room_canvas(app: AppHandle) -> Result<(), String> {
    if let Some(window) = app.get_webview_window("room-canvas") {
        window.close().map_err(|error| error.to_string())?;
    }
    Ok(())
}

fn validate_external_web_url(url: &str) -> Result<Url, String> {
    let parsed = Url::parse(url).map_err(|_| "Link ist ungültig.".to_string())?;
    if !matches!(parsed.scheme(), "http" | "https") {
        return Err("Nur Weblinks mit http oder https sind erlaubt.".to_string());
    }
    Ok(parsed)
}

#[cfg(test)]
mod tests {
    use super::{feedback_email_url, validate_external_web_url};

    #[test]
    fn feedback_subject_preserves_build_metadata() {
        assert_eq!(
            feedback_email_url("main", "1.2.3-beta+42", "macOS 26.2").unwrap(),
            "mailto:mail@jujies.app?subject=Tafelraum%20Feedback%201.2.3-beta%2B42%20%28macOS%2026.2%29"
        );
    }


    #[test]
    fn feedback_rejects_room_and_unknown_windows() {
        for label in ["room-canvas", "other", "main-copy"] {
            assert!(feedback_email_url(label, "1.2.3", "macOS").is_err());
        }
    }

    #[test]
    fn teacher_approval_only_evaluates_bounded_ids_and_hashes() {
        let id = "5d147e02-9179-4150-963d-1152c53c5e35";
        let line = format!("TAFELRAUM_AI_CHECK {id} {id} {} tafelraum-v1", "f".repeat(64));
        let (challenge, script, direct) = super::teacher_ai_query(&line, 49318).unwrap();
        assert!(direct);
        assert!(!super::teacher_ai_query(&line.replace("tafelraum-v1","video-lab-v1"),49318).unwrap().2);
        let (_, media_script, media_direct) =
            super::teacher_ai_query(&line.replace("tafelraum-v1", "media-v1"), 49317).unwrap();
        assert!(media_direct);
        assert!(media_script.contains("http://127.0.0.1:49317"));
        assert!(media_script.contains("document.hasFocus()"));
        assert!(media_script.contains("navigator.userActivation"));
        assert!(media_script.contains(&format!(
            "tafelraumConsumeTeacherAiAction?.('{id}', '{}', 'media-v1')", "f".repeat(64)
        )));
        let (_, chat_script, chat_direct) =
            super::teacher_ai_query(&line.replace("tafelraum-v1", "lesson-chat-v1"), 49317).unwrap();
        assert!(!chat_direct);
        assert!(chat_script.contains("tafelraumConsumeLessonChatAccess"));
        let (_, image_script, image_direct) =
            super::teacher_ai_query(&line.replace("tafelraum-v1", "image-v1"), 49317).unwrap();
        assert!(!image_direct);
        assert!(image_script.contains("image-v1") && image_script.contains("document.hasFocus()"));

        let search_line = line.replace("tafelraum-v1", "search-v1");
        let (search_challenge, search_script, search_direct) =
            super::teacher_ai_query(&search_line, 49317).unwrap();
        assert_eq!(search_challenge, id);
        assert!(!search_direct);
        for guard in ["window !== window.top", "http://127.0.0.1:49317", "document.hasFocus()", "navigator.userActivation"] {
            assert!(search_script.contains(guard));
        }
        assert!(search_script.contains(&format!(
            "tafelraumConsumeTeacherAiAction?.('{id}', '{}', 'search-v1')", "f".repeat(64)
        )));
        assert!(super::teacher_ai_query(&search_line.replace(&"f".repeat(64), "bad-hash"), 49317).is_none());

        assert!(super::teacher_ai_query(&line.replace("tafelraum-v1","other"),49318).is_none());
        assert_eq!(challenge, id);
        assert!(script.contains("http://127.0.0.1:49318"));
        assert!(script.contains("navigator.userActivation"));
        for invalid in [line.replace(id, "';alert(1);//"), format!("{line} extra"),
            line.replace('f', "'"), "TAFELRAUM_READY 49318".into()] {
            assert!(super::teacher_ai_query(&invalid, 49318).is_none());
        }
    }

    #[test]
    fn external_links_allow_only_http_and_https() {
        assert!(validate_external_web_url("https://example.org/material").is_ok());
        assert!(validate_external_web_url("http://example.org/material").is_ok());
        assert!(validate_external_web_url("file:///Users/test/material.pdf").is_err());
        assert!(validate_external_web_url("javascript:alert(1)").is_err());
        assert!(validate_external_web_url("not a url").is_err());
    }
}

fn install_menu(app: &tauri::App) -> tauri::Result<()> {
    let check_updates =
        MenuItemBuilder::with_id("check-updates", "Nach Updates suchen …").build(app)?;
    #[cfg(windows)]
    let about = Some(tauri::menu::AboutMetadata {
        name: Some("Tafelraum".into()),
        version: Some(app.package_info().version.to_string()),
        ..Default::default()
    });
    #[cfg(not(windows))]
    let about = None;
    // The predefined macOS Quit calls terminate: directly, bypassing Tauri's exit request.
    let quit = MenuItemBuilder::with_id("quit-app", "Tafelraum beenden");
    #[cfg(target_os = "macos")]
    let quit = quit.accelerator("Cmd+Q");
    let quit = quit.build(app)?;
    let mut app_menu = SubmenuBuilder::new(app, "Tafelraum").about_with_text("Über Tafelraum", about).separator();
    if official_updates_enabled(app.handle()) { app_menu = app_menu.item(&check_updates); }
    #[cfg(target_os = "macos")]
    let app_menu = app_menu.text("open-licenses", "Lizenzen öffnen");
    let app_menu = app_menu.text("open-data", "Lokalen Datenordner öffnen")
        .separator()
        .item(&quit)
        .build()?;
    let edit_menu = SubmenuBuilder::new(app, "Bearbeiten")
        .undo_with_text("Rückgängig")
        .redo_with_text("Wiederholen")
        .separator()
        .cut_with_text("Ausschneiden")
        .copy_with_text("Kopieren")
        .paste_with_text("Einfügen")
        .select_all_with_text("Alles auswählen")
        .build()?;
    let window_menu = SubmenuBuilder::new(app, "Fenster")
        .minimize_with_text("Minimieren")
        .close_window_with_text("Fenster schließen")
        .build()?;
    let menu = MenuBuilder::new(app)
        .item(&app_menu)
        .item(&edit_menu)
        .item(&window_menu)
        .build()?;
    app.set_menu(menu)?;
    app.manage(UpdateMenuItem(check_updates));
    Ok(())
}

// The child sends only nonces, a digest and a fixed protocol. The callback
// runs in the top-level teacher document. Only the child pipe receives a reply.
#[cfg(any(not(debug_assertions), test))]
fn teacher_ai_query(line: &str, port: u16) -> Option<(&str, String, bool)> {
    let mut fields = line.split_whitespace();
    if fields.next()? != "TAFELRAUM_AI_CHECK" { return None; }
    let challenge = fields.next()?;
    let action = fields.next()?;
    let digest = fields.next()?;
    let protocol = fields.next()?;
    if !matches!(protocol, "tafelraum-v1" | "video-lab-v1" | "lesson-chat-v1" | "media-v1" | "search-v1" | "image-v1") {
        return None;
    }
    let is_id = |id: &str| id.len() == 36 && id.bytes().all(|b| b.is_ascii_hexdigit() || b == b'-');
    if !is_id(challenge) || !is_id(action) || digest.len() != 64
        || !digest.bytes().all(|b| b.is_ascii_hexdigit()) || fields.next().is_some() {
        return None;
    }
    if protocol == "lesson-chat-v1" {
        let script = format!(r#"(() => {{
            if (window !== window.top || location.origin !== 'http://127.0.0.1:{port}' ||
                !['/', '/index.html'].includes(location.pathname)) return false;
            return window.tafelraumConsumeLessonChatAccess?.('{action}', '{digest}') === true;
        }})()"#);
        return Some((challenge, script, false));
    }
    let script = format!(r#"(() => {{
        if (window !== window.top || location.origin !== 'http://127.0.0.1:{port}' ||
            !['/', '/index.html'].includes(location.pathname) || !document.hasFocus() ||
            !navigator.userActivation?.isActive) return false;
        return window.tafelraumConsumeTeacherAiAction?.('{action}', '{digest}', '{protocol}') === true;
    }})()"#);
    Some((challenge, script, matches!(protocol, "tafelraum-v1" | "media-v1")))
}

#[cfg(not(debug_assertions))]
async fn recover_after_install_failure(app: &AppHandle, error: String) -> String {
    // The Windows pre-exit hook only runs after successful extraction.
    let Some(server) = app.try_state::<ServerProcess>() else { return error; };
    if !server.0.lock().is_ok_and(|slot| slot.is_none()) { return error; }
    let handle = app.clone();
    let recovery = tauri::async_runtime::spawn_blocking(move || -> Result<(), String> {
        let (sender, receiver) = std::sync::mpsc::channel();
        let pid = launch_local_server(&handle, Some(sender)).map_err(|e| e.to_string())?;
        let server = handle.state::<ServerProcess>();
        if !server.wait_for_restart(pid, receiver, Duration::from_secs(30)) {
            return Err("Lokaler Dienst nicht verfügbar".into());
        }
        // Keep the edit guard until the replacement can serve the reload.
        // Reload renews the process-scoped capabilities of interactive materials.
        let window = handle.get_webview_window("main").ok_or("Lehreransicht nicht verfügbar")?;
        window.reload().map_err(|e| e.to_string())
    }).await;
    if matches!(recovery, Ok(Ok(()))) {
        log_update(app, "Windows-Update fehlgeschlagen; eigener Dienst wieder gestartet.");
        error
    } else {
        log_update(app, format!("Lokaler Wiederanlauf fehlgeschlagen: {recovery:?}"));
        format!("{error}\nDie Änderungen wurden gespeichert. Bitte Tafelraum neu starten.")
    }
}

#[cfg(not(debug_assertions))]
fn start_local_server(app: &AppHandle) -> Result<(), Box<dyn std::error::Error>> {
    launch_local_server(app, None).map(|_| ())
}

#[cfg(not(debug_assertions))]
fn launch_local_server(app: &AppHandle, recovery: Option<std::sync::mpsc::Sender<bool>>) -> Result<u32, Box<dyn std::error::Error>> {
    let handle = app.clone();
    if let Some(server) = app.try_state::<ServerProcess>() {
        if server.0.lock().map_err(|_| "Lokaler Dienst nicht verfügbar")?.is_some() {
            return Err("Lokaler Dienst läuft bereits".into());
        }
    }
    let local_port = app.state::<DesktopRelease>().port;
    let resource_dir = app.path().resource_dir()?;
    let data_root = app.path().app_data_dir()?;
    let log_dir = app.path().app_log_dir()?;
    fs::create_dir_all(&data_root)?;
    #[cfg(target_os = "macos")]
    if archive_backup::recover_scratch(&data_root).is_err(){
        eprintln!("Backup scratch cleanup deferred");
    }
    fs::create_dir_all(&log_dir)?;

    let node_path = resource_dir.join(if cfg!(target_os = "windows") { "desktop-resources/runtime/node.exe" } else { "desktop-resources/runtime/node" });
    let lesson_chat_qa = app.state::<DesktopRelease>().channel == "qa-lesson-chat";
    let server_path = resource_dir.join(if lesson_chat_qa {
        "desktop-resources/experiments/agent-integration/start.mjs"
    } else { "desktop-resources/server/desktop-server.mjs" });
    let web_root = resource_dir.join("desktop-resources/web");
    #[cfg(target_os = "macos")]
    let archive_id = archives::launch(&data_root,&resource_dir.join("desktop-resources"))?;
    #[cfg(target_os = "macos")]
    let archive_root = if archive_id==archives::RECOVERY {data_root.join("recovery-disabled")}else{archives::root(&data_root,&archive_id)?};
    #[cfg(not(target_os = "macos"))]
    let archive_root = data_root.join("unterrichtsarchiv");
    let log_path = log_dir.join("tafelraum-desktop.log");
    let stderr = File::options().create(true).append(true).open(log_path)?;

    let mut command = Command::new(node_path);
    #[cfg(target_os = "windows")]
    { use std::os::windows::process::CommandExt; command.creation_flags(0x08000000); }
    let release = app.state::<DesktopRelease>();
    let native_ai = cfg!(target_os = "macos") && (matches!(release.channel, "public" | "colleagues") || release.development_mac());
    if native_ai || lesson_chat_qa {
        // No inherited Node preload, debugging or TLS interception hooks.
        for name in ["NODE_OPTIONS","NODE_PATH","NODE_DEBUG","NODE_DEBUG_NATIVE","NODE_EXTRA_CA_CERTS","NODE_TLS_REJECT_UNAUTHORIZED",
            "NODE_USE_ENV_PROXY","SSLKEYLOGFILE","SSL_CERT_FILE","SSL_CERT_DIR","DYLD_INSERT_LIBRARIES"] {
            command.env_remove(name);
        }
    }
    command.arg(server_path)
        .arg("--port").arg(local_port.to_string())
        .arg("--parent-pid").arg(std::process::id().to_string());
    if lesson_chat_qa {
        command.arg("--desktop-profile").arg(data_root.join("experiment"));
        command.env("PATH", "/usr/bin:/bin:/opt/homebrew/bin:/usr/local/bin");
        if local_port == desktop_release::LESSON_CHAT_LIVE_PORT { command.arg("--chatgpt"); }
    } else {
        #[cfg(target_os = "macos")]
        command.arg("--archive-id").arg(&archive_id).arg("--data-root").arg(&data_root);
        command.args(["--lesson-session","pipe"]).arg("--web-root").arg(web_root)
            .arg("--archive-root").arg(archive_root)
            .arg("--native-ai-channel").arg(if native_ai { release.channel } else { "disabled" });
    }
    let mut child = command
        .stdin(if native_ai || lesson_chat_qa { Stdio::piped() } else { Stdio::null() })
        .stdout(Stdio::piped())
        .stderr(Stdio::from(stderr))
        .spawn()?;
    let pid = child.id();
    #[cfg(target_os = "macos")]
    let approval = if native_ai {
        child.stdin.take().map(teacher_ai::ApprovalPipe::new).map(std::sync::Arc::new)
    } else {
        None
    };
    let stdout = child
        .stdout
        .take()
        .ok_or("Lokaler Server liefert keinen Startstatus.")?;
    let server = RunningServer {
        child,
        #[cfg(target_os = "macos")]
        approval: approval.clone(),
    };
    if let Some(slot) = app.try_state::<ServerProcess>() {
        *slot.0.lock().map_err(|_| "Lokaler Dienst nicht verfügbar")? = Some(server);
    } else {
        app.manage(ServerProcess(Mutex::new(Some(server))));
    }

    std::thread::spawn(move || {
        let mut reader = BufReader::new(stdout);
        let mut line = String::new();
        let read = reader.read_line(&mut line).is_ok();
        let ready = if lesson_chat_qa {
            read && line.trim() == format!("TAFELRAUM_READY {local_port}")
        } else {
            let key = lesson_open::ServiceKey::from_ready(&line, local_port);
            read && key.is_some_and(|key| {
                #[cfg(target_os = "macos")]
                { handle.manage(key) }
                #[cfg(not(target_os = "macos"))]
                { handle.state::<Mutex<Option<lesson_open::ServiceKey>>>().lock()
                    .is_ok_and(|mut slot| { *slot = Some(key); true }) }
            })
        };
        // A recovery reply belongs only to its waiting updater. Never enqueue
        // a second navigation after a timeout has released the teacher view.
        if let Some(sender) = recovery {
            let _ = sender.send(ready);
            return;
        }
        #[cfg(target_os = "macos")]
        if !lesson_chat_qa && !handle.manage(archives::Active(archive_id)) {
            stop_local_server(&handle);
            show_message(&handle,"Tafelraum","Archiv konnte nicht geöffnet werden.",MessageDialogKind::Error);
            return;
        }
        let window_handle = handle.clone();
        let _ = handle.run_on_main_thread(move || {
            match window_handle.state::<ServerProcess>().start_status(pid, ready) {
                StartStatus::Cancelled => return,
                StartStatus::Failed => {
                    show_message(
                        &window_handle,
                        "Tafelraum konnte nicht starten",
                        "Der lokale Tafelraum-Dienst konnte nicht geöffnet werden. Details stehen im lokalen Protokollordner.",
                        MessageDialogKind::Error,
                    );
                    return;
                }
                StartStatus::Ready => {}
            }
            if let Some(window) = window_handle.get_webview_window("main") {
                if let Ok(url) = format!("http://127.0.0.1:{local_port}/").parse() {
                    if window.navigate(url).is_ok() {
                        #[cfg(target_os = "macos")]
                        if window_handle.try_state::<archives::Active>().is_some_and(|a| a.0==archives::RECOVERY) {return}
                        window_handle.state::<PersistenceExit>().teacher_opened();
                    } else {
                        show_message(&window_handle, "Tafelraum konnte nicht starten",
                            "Die Lehreransicht konnte nicht geöffnet werden.", MessageDialogKind::Error);
                    }
                }
            }
        });
        if !ready { return; }
        #[cfg(target_os = "macos")]
        if let Some(pipe) = approval {
            // Keychain may block the approval worker. Keep reading the same
            // child's revocation acknowledgement independently of it.
            let (queries, pending) = std::sync::mpsc::sync_channel::<(String, Option<u64>)>(4);
            let approval = pipe.clone();
            std::thread::spawn(move || {
                for (line, generation) in pending {
                    teacher_ai::answer(&handle, pid, &line, &approval, generation);
                }
            });
            loop {
                line.clear();
                if !matches!(reader.read_line(&mut line), Ok(n) if n > 0) {
                    break;
                }
                if pipe.acknowledge(&line) || !line.starts_with("TAFELRAUM_AI_CHECK ") {
                    continue;
                }
                let generation = if line.split_whitespace().last() == Some("media-v1") {
                    let Some(generation) = pipe.media_generation() else { continue; };
                    Some(generation)
                } else {
                    None
                };
                let _ = queries.try_send((std::mem::take(&mut line), generation));
            }
            pipe.disconnect();
        }
    });
    Ok(pid)
}

#[cfg(debug_assertions)]
fn start_local_server(_app: &AppHandle) -> Result<(), Box<dyn std::error::Error>> {
    Ok(())
}

fn stop_local_server(app: &AppHandle) {
    if let Some(server) = app.try_state::<ServerProcess>() {
        let release = app.state::<DesktopRelease>();
        server.stop(release.channel == "qa-lesson-chat", cfg!(target_os = "macos") || release.supports_teacher_chat());
    }
}

pub fn run() {
    let context = tauri::generate_context!();
    let mut release = DesktopRelease::from_config(context.config()).expect("Invalid desktop delivery configuration");
    release.lesson_chat_start_mode(std::env::args_os().any(|arg| arg == "--chatgpt"));
    let updates_enabled = release.updates_enabled();
    let builder = tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _| {
            #[cfg(windows)]
            lesson_open::enqueue(app, _args.into_iter().skip(1).map(std::path::PathBuf::from));
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.show();
                let _ = window.unminimize();
                let _ = window.set_focus();
            }
        }))
        .plugin(tauri_plugin_dialog::init())
        .manage(lesson_open::Inbox::default())
        .manage(std::sync::Mutex::new(None::<lesson_open::ServiceKey>))
        .manage(release)
        .manage(UpdateState::new())
        .manage(UiLanguage::default())
        .manage(PersistenceExit::new(cfg!(debug_assertions)))
        .invoke_handler(tauri::generate_handler![
            teacher_ai::manage_ai_connection,
            approved_app::read_approved_app,
            desktop_update_overview,
            request_desktop_update_check,
            desktop_print::print_desktop_webview,
            chat_audio::save_chat_audio,
            canvas_snapshot::capture_teacher_canvas,
            restore_pan_cursor,
            #[cfg(target_os = "macos")]
            archive_backup::archive_backup,
            #[cfg(target_os = "macos")]
            archives::manage_archives,
            lesson_package::save_lesson_package,
            #[cfg(target_os = "macos")]
            lesson_package::share_lesson_package,
            lesson_open::next_opened_lesson,
            lesson_open::inspect_opened_lesson,
            lesson_open::release_opened_lesson,
            open_external_web_url,
            open_feedback_email,
            room_display_inventory,
            room_display_transition,
            open_room_canvas,
            close_room_canvas,
            confirm_desktop_persistence,
            set_ui_language,
            set_interface_zoom,
        ])
        .setup(|app| {
            #[cfg(target_os = "macos")]
            {
                macos_termination::install(app.handle())?;
                room_display::observe_displays();
                install_chat_dictation(app)?;
            }
            #[cfg(windows)]
            lesson_open::enqueue(app.handle(), std::env::args_os().skip(1).map(std::path::PathBuf::from));
            install_menu(app)?;
            start_local_server(app.handle()).map_err(|error| error.to_string())?;
            Ok(())
        })
        .on_menu_event(|app, event| match event.id().as_ref() {
            "quit-app" => app.exit(0),
            "check-updates" => check_for_updates(app.clone(), true),
            #[cfg(target_os = "macos")]
            "open-licenses" => {
                let result = app.path().resource_dir().map_err(|e| e.to_string())
                    .and_then(|path| system_open::open_folder(&path.join("desktop-resources/runtime/licenses")));
                if let Err(error) = result {
                    show_message(app, "Lizenzen konnten nicht geöffnet werden", error, MessageDialogKind::Error);
                }
            }
            "open-data" => {
                let result = app.path().app_data_dir().map_err(|e| e.to_string())
                    .and_then(|path| {
                        fs::create_dir_all(&path).map_err(|e| e.to_string())?;
                        system_open::open_folder(&path)
                    });
                if let Err(error) = result {
                    show_message(app, "Datenordner konnte nicht geöffnet werden", error, MessageDialogKind::Error);
                }
            }
            _ => {}
        });

    let builder = if updates_enabled { builder.plugin(tauri_plugin_updater::Builder::new().build()) } else { builder };
    let app = builder
        .build(context)
        .expect("Tafelraum konnte nicht aufgebaut werden");
    app.run(|handle, event| {
        #[cfg(target_os = "macos")]
        if let RunEvent::Opened { urls } = &event {
            lesson_open::enqueue(handle, urls.iter().filter(|u| u.scheme()=="file" && u.host_str().is_none())
                .filter_map(|u| u.to_file_path().ok()));
        }
        match &event {
            RunEvent::WindowEvent { label, event: tauri::WindowEvent::CloseRequested { api, .. }, .. }
                if label == "main" && handle.state::<PersistenceExit>().needs_saved_exit() => {
                    api.prevent_close();
                    request_saved_exit(handle);
                }
            RunEvent::ExitRequested { api, .. }
                if handle.state::<PersistenceExit>().needs_saved_exit() => {
                    api.prevent_exit();
                    request_saved_exit(handle);
                }
            _ => {}
        }
        if let RunEvent::WindowEvent { label, event: tauri::WindowEvent::Destroyed, .. } = &event {
            if label == "room-canvas" {
                let _ = handle.emit_to("main", "room-canvas-closed", ());
            } else if label == "main" {
                if let Some(room) = handle.get_webview_window("room-canvas") {
                    let _ = room.close();
                }
            }
        }
        #[cfg(not(debug_assertions))]
        match &event {
            RunEvent::Ready if official_updates_enabled(handle) => {
                check_for_updates(handle.clone(), false);
                let app = handle.clone();
                std::thread::spawn(move || loop {
                    std::thread::sleep(Duration::from_secs(60));
                    if app.state::<UpdateState>().should_check_automatically() {
                        check_for_updates(app.clone(), false);
                    }
                });
            }
            RunEvent::WindowEvent {
                event: tauri::WindowEvent::Focused(true),
                ..
            } if official_updates_enabled(handle) && handle.state::<UpdateState>().should_check_automatically() => {
                check_for_updates(handle.clone(), false)
            }
            _ => {}
        }
        if matches!(event, RunEvent::Exit) {
            stop_local_server(handle);
        }
    });
}

fn request_saved_exit(app: &AppHandle) {
    // Recovery can veto quit during archive work, but has no editor to acknowledge a flush.
    let state = app.state::<PersistenceExit>();
    if !state.has_teacher() || state.busy.swap(true, Ordering::SeqCst) { return; }
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        match persistence_exit::flush(&app).await {
            Ok(()) => {
                app.state::<PersistenceExit>().approved.store(true, Ordering::SeqCst);
                app.exit(0);
            }
            Err(error) => {
                persistence_exit::release(&app);
                app.state::<PersistenceExit>().busy.store(false, Ordering::SeqCst);
                show_message(&app, "Nicht gespeichert", error, MessageDialogKind::Error);
            }
        }
    });
}

#[cfg(target_os = "macos")]
mod macos_termination;
