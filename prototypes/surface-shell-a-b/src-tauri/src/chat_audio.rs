use base64::{engine::general_purpose::STANDARD, Engine};
use tauri_plugin_dialog::DialogExt;

#[tauri::command]
pub async fn save_chat_audio(
    window: tauri::WebviewWindow,
    name: String,
    data: String,
) -> Result<(), ()> {
    if window.label() != "main"
        || name.contains(['/', '\\', ':'])
        || name.chars().any(char::is_control)
    {
        return Err(());
    }
    let (_, ext) = name.rsplit_once('.').ok_or(())?;
    if !matches!(
        ext,
        "wav" | "mp3" | "aac" | "m4a" | "ogg" | "oga" | "opus" | "webm" | "flac"
    ) {
        return Err(());
    }
    let bytes = STANDARD.decode(data).map_err(|_| ())?;
    let Some(file) = window
        .dialog()
        .file()
        .set_parent(&window)
        .add_filter("Audio", &[ext])
        .set_file_name(&name)
        .blocking_save_file()
    else {
        return Ok(());
    };
    let path = file.into_path().map_err(|_| ())?;
    if path.extension().and_then(|v| v.to_str()) != Some(ext) {
        return Err(());
    }
    std::fs::write(path, bytes).map_err(|_| ())
}
