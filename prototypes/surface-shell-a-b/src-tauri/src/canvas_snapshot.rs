#[tauri::command]
pub(crate) async fn capture_teacher_canvas(
    window: tauri::WebviewWindow,
    app: tauri::AppHandle,
    rect: [f64; 4],
) -> Result<String, String> {
    #[cfg(target_os = "macos")]
    {
        use tauri::Manager;
        let release = app.state::<crate::desktop_release::DesktopRelease>();
        if release.channel == "colleagues"
            && !release.updates_enabled
            && window.label() == "main"
            && window.url().is_ok_and(|url| {
                url.origin().ascii_serialization() == format!("http://127.0.0.1:{}", release.port)
                    && matches!(url.path(), "/" | "/index.html")
            })
            && rect
                .into_iter()
                .all(|value| value.is_finite() && (0.0..=16384.0).contains(&value))
            && rect[2] >= 1.0
            && rect[3] >= 1.0
        {
            return snapshot(window, rect, release.port).await;
        }
    }
    #[cfg(not(target_os = "macos"))]
    let _ = (window, app, rect);
    Err("Native Canvasaufnahme nicht verfügbar.".into())
}

#[cfg(target_os = "macos")]
async fn snapshot(
    window: tauri::WebviewWindow,
    [x, y, width, height]: [f64; 4],
    port: u16,
) -> Result<String, String> {
    use std::ffi::{c_char, c_void, CStr};
    use tauri::async_runtime::{channel, Sender};

    extern "C" {
        fn tafelraum_canvas_snapshot(
            peer: *mut c_void,
            x: f64,
            y: f64,
            width: f64,
            height: f64,
            port: u16,
            context: *mut c_void,
            complete: extern "C" fn(*mut c_void, *const c_char),
        );
    }
    extern "C" fn complete(context: *mut c_void, data: *const c_char) {
        // The native callback owns this allocation and calls us exactly once.
        let sender = unsafe { Box::from_raw(context.cast::<Sender<Option<String>>>()) };
        let image = (!data.is_null()).then(|| {
            unsafe { CStr::from_ptr(data) }
                .to_string_lossy()
                .into_owned()
        });
        let _ = sender.try_send(image);
    }
    let (sender, mut receiver) = channel::<Option<String>>(1);
    window
        .with_webview(move |webview| unsafe {
            tafelraum_canvas_snapshot(
                webview.inner(),
                x,
                y,
                width,
                height,
                port,
                Box::into_raw(Box::new(sender)).cast(),
                complete,
            );
        })
        .map_err(|error| error.to_string())?;
    receiver
        .recv()
        .await
        .flatten()
        .ok_or_else(|| "Die Tafel konnte nicht aufgenommen werden.".into())
}
