use std::sync::OnceLock;
use tauri::{AppHandle, Manager};

static APP: OnceLock<AppHandle> = OnceLock::new();

extern "C" {
    fn tafelraum_install_termination_guard() -> bool;
}

pub(super) fn install(app: &AppHandle) -> Result<(), &'static str> {
    APP.set(app.clone()).map_err(|_| "Beenden-Schutz bereits eingerichtet.")?;
    // Tauri setup runs on the main thread with its AppKit delegate installed.
    if unsafe { tafelraum_install_termination_guard() } {
        Ok(())
    } else {
        Err("Der macOS-Speicherschutz konnte nicht eingerichtet werden.")
    }
}

#[no_mangle]
extern "C" fn tafelraum_request_saved_exit() -> bool {
    let Some(app) = APP.get() else { return true };
    if app.state::<super::PersistenceExit>().needs_saved_exit() {
        super::request_saved_exit(app);
        return true;
    }
    false
}
