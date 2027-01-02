// Only the OS supplies paths. The UI holds an opaque id, never the document bytes.
use futures_util::{
    future::{try_join, AbortHandle, Abortable},
    TryStreamExt,
};
use http_body_util::{BodyExt, Either, Empty, Limited, StreamBody};
use hyper::{body::Frame, client::conn::http1, Request};
use hyper_util::rt::TokioIo;
use ring::{
    hmac,
    rand::{SecureRandom, SystemRandom},
};
use std::{
    collections::VecDeque,
    fs::{self, File},
    path::PathBuf,
    sync::Mutex,
    time::{Duration, Instant, SystemTime},
};
use tauri::{ipc::Channel, AppHandle, Emitter, Manager, WebviewWindow};
use tokio::{
    io::{AsyncReadExt, AsyncSeekExt},
    net::TcpStream,
};
use tokio_util::io::ReaderStream;

const LIMIT: u64 = 256 * 1024 * 1024;
const REVIEW_LIMIT: usize = 32 * 1024 * 1024;

// Only a packaged app has a child process. The key never crosses the webview.
#[derive(Clone)]
pub struct ServiceKey(hmac::Key);
impl ServiceKey {
    pub fn from_ready(line: &str, port: u16) -> Option<Self> {
        let key = line
            .trim_end()
            .strip_prefix(&format!("TAFELRAUM_READY {port} "))?;
        (key.len() == 64 && key.bytes().all(|c| c.is_ascii_hexdigit()))
            .then(|| Self(hmac::Key::new(hmac::HMAC_SHA256, key.as_bytes())))
    }

    #[cfg(target_os = "macos")]
    pub(super) fn sign_backup(&self, nonce:&str)->String {
        hmac::sign(&self.0, format!("lock:{nonce}").as_bytes()).as_ref()
            .iter().map(|b| format!("{b:02x}")).collect()
    }
    pub(super) fn verify(&self, nonce: &str, proof: &str) -> Result<(), &'static str> {
        if proof.len() != 64 || !proof.is_ascii() {
            return Err("service");
        }
        let mut tag = [0u8; 32];
        for (i, byte) in tag.iter_mut().enumerate() {
            *byte = u8::from_str_radix(&proof[i * 2..i * 2 + 2], 16).map_err(|_| "service")?;
        }
        hmac::verify(&self.0, nonce.as_bytes(), &tag).map_err(|_| "service")
    }
}
pub(super) fn challenge() -> Result<String, &'static str> {
    let mut bytes = [0u8; 32];
    SystemRandom::new()
        .fill(&mut bytes)
        .map_err(|_| "service")?;
    Ok(bytes.iter().map(|b| format!("{b:02x}")).collect())
}

const CHUNK: usize = 512 * 1024;
#[derive(Default)]
pub struct Inbox(Mutex<Documents>);

#[derive(Default)]
struct Documents {
    pending: VecDeque<PathBuf>,
    sequence: u64,
    opening: Option<PathBuf>,
    current: Option<Opened>,
}

struct Opened {
    path: PathBuf,
    file: File,
    modified: Option<SystemTime>,
    info: Document,
    active: Option<AbortHandle>,
}
impl Drop for Opened {
    fn drop(&mut self) {
        if let Some(active) = self.active.take() {
            active.abort();
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Document {
    native_id: u64,
    size: u64,
}
impl Documents {
    fn push(&mut self, path: PathBuf) -> bool {
        if !path.is_absolute()
            || !path
                .extension()
                .is_some_and(|ext| ext.eq_ignore_ascii_case("tafelraum"))
            || self.opening.as_ref() == Some(&path)
            || self.current.as_ref().is_some_and(|doc| doc.path == path)
            || self.pending.contains(&path)
            || self.pending.len() >= 32
        {
            return false;
        }
        #[cfg(windows)]
        if !matches!(path.components().next(), Some(std::path::Component::Prefix(p)) if matches!(p.kind(), std::path::Prefix::Disk(_)))
        {
            return false;
        }
        self.pending.push_back(path);
        true
    }

    fn matching(&mut self, id: u64) -> Option<&mut Opened> {
        self.current.as_mut().filter(|doc| doc.info.native_id == id)
    }
    fn release(&mut self, id: u64) {
        if self.matching(id).is_some() {
            self.current = None;
        }
    }
}

impl Inbox {
    fn next(&self) -> Result<Option<Document>, &'static str> {
        self.next_with(Opened::open)
    }
    fn next_with(
        &self,
        open: impl FnOnce(PathBuf, u64) -> Result<Opened, &'static str>,
    ) -> Result<Option<Document>, &'static str> {
        let (path, id) = {
            let mut docs = self.0.lock().map_err(|_| "invalid")?;
            if docs.opening.is_some() {
                return Err("busy");
            }
            docs.current = None;
            let Some(path) = docs.pending.pop_front() else {
                return Ok(None);
            };
            docs.sequence += 1;
            docs.opening = Some(path.clone());
            (path, docs.sequence)
        };
        // A cloud provider may block open or metadata. OS events can still enqueue.
        let opened = open(path, id);
        let mut docs = self.0.lock().map_err(|_| "invalid")?;
        docs.opening = None;
        let opened = opened?;
        let info = opened.info;
        docs.current = Some(opened);
        Ok(Some(info))
    }
}
impl Opened {
    fn open(path: PathBuf, id: u64) -> Result<Self, &'static str> {
        if !fs::symlink_metadata(&path).is_ok_and(|m| m.is_file()) {
            return Err("invalid-document");
        }
        let file = File::open(&path).map_err(|_| "invalid-document")?;
        let meta = file.metadata().map_err(|_| "invalid-document")?;
        let size = meta.len();
        if size > LIMIT {
            return Err("size");
        }
        if size == 0 || !meta.is_file() {
            return Err("invalid-document");
        }

        Ok(Self {
            path,
            file,
            modified: meta.modified().ok(),
            info: Document {
                native_id: id,
                size,
            },
            active: None,
        })
    }
}

pub fn enqueue(app: &AppHandle, paths: impl IntoIterator<Item = PathBuf>) {
    let inbox = app.state::<Inbox>();
    let Ok(mut docs) = inbox.0.lock() else { return };
    let mut added = false;
    for path in paths {
        added |= docs.push(path);
    }
    drop(docs);
    if added {
        if let Some(window) = app.get_webview_window("main") {
            let _ = window.show();
            let _ = window.unminimize();
            let _ = window.set_focus();
            let _ = window.emit_to("main", "lesson-open", ());
        }
    }
}

fn teacher_port(window: &WebviewWindow, app: &AppHandle) -> Result<u16, &'static str> {
    let origin = super::desktop_origin(app).map_err(|_| "invalid")?;
    let url = window.url().map_err(|_| "invalid")?;
    if window.label() != "main"
        || url.origin().ascii_serialization() != origin
        || url.host_str() != Some("127.0.0.1")
        || url.scheme() != "http"
        || !matches!(url.path(), "/" | "/index.html")
    {
        return Err("invalid");
    }
    url.port_or_known_default().ok_or("invalid")
}

#[tauri::command]
pub async fn next_opened_lesson(
    window: WebviewWindow,
    app: AppHandle,
) -> Result<Option<Document>, &'static str> {
    teacher_port(&window, &app)?;
    tauri::async_runtime::spawn_blocking(move || app.state::<Inbox>().next())
        .await
        .map_err(|_| "invalid")?
}

#[tauri::command]
pub fn release_opened_lesson(
    window: WebviewWindow,
    app: AppHandle,
    id: u64,
) -> Result<(), &'static str> {
    teacher_port(&window, &app)?;
    app.state::<Inbox>()
        .0
        .lock()
        .map_err(|_| "invalid")?
        .release(id);
    Ok(())
}

// Drive the socket and request in the same future. Dropping it also stops
// uploads and disconnects the server's pending inspection. No proxy or redirects.
async fn upload(
    port: u16,
    service: Option<ServiceKey>,
    file: File,
    size: u64,
    modified: Option<SystemTime>,
    progress: impl Fn(u64) + Send + 'static,
) -> Result<Vec<u8>, &'static str> {
    let mut file = tokio::fs::File::from_std(file);
    let meta = file.metadata().await.map_err(|_| "invalid-document")?;
    if meta.len() != size || meta.modified().ok() != modified {
        return Err("invalid-document");
    }
    file.rewind().await.map_err(|_| "invalid-document")?;
    let mut sent = 0;
    let mut last = Instant::now();
    let stream = ReaderStream::with_capacity(file.take(size), CHUNK).map_ok(move |bytes| {
        sent += bytes.len() as u64;
        if sent == size || last.elapsed() >= Duration::from_millis(60) {
            progress(sent);
            last = Instant::now();
        }
        Frame::data(bytes)
    });
    let socket = TcpStream::connect((std::net::Ipv4Addr::LOCALHOST, port))
        .await
        .map_err(|_| "transfer")?;
    let (mut sender, connection) = http1::handshake(TokioIo::new(socket))
        .await
        .map_err(|_| "transfer")?;
    let request = Request::post("/api/archive/packages/inspect?id=")
        .header("Host", format!("127.0.0.1:{port}"))
        .header("Connection", "close")
        .header("X-Tafelraum-Package", "1")
        .header("Content-Length", size)
        .header("X-Tafelraum-Review", "1")
        .body(Either::Right(StreamBody::new(stream)))
        .map_err(|_| "transfer")?;
    let response = async move {
        if let Some(key) = service {
            // Use this same HTTP/1 connection for both proof and request. Never reconnect
            // between the check and the upload, even if the local service exits.
            let nonce = challenge()?;
            let proof = Request::head("/api/archive/packages/service")
                .header("Host", format!("127.0.0.1:{port}"))
                .header("X-Tafelraum-Challenge", &nonce)
                .body(Either::Left(Empty::<hyper::body::Bytes>::new()))
                .map_err(|_| "service")?;
            let answer = sender.send_request(proof).await.map_err(|_| "service")?;
            if answer.status().as_u16() != 204 {
                return Err("service");
            }
            let tag = answer
                .headers()
                .get("x-tafelraum-proof")
                .and_then(|v| v.to_str().ok())
                .ok_or("service")?;
            key.verify(&nonce, tag)?;
            sender.ready().await.map_err(|_| "service")?;
        }
        let response = sender.send_request(request).await.map_err(|_| "transfer")?;
        let status = response.status();
        let body = Limited::new(response.into_body(), REVIEW_LIMIT)
            .collect()
            .await
            .map_err(|_| "transfer")?
            .to_bytes();
        if status.as_u16() == 413 {
            return Err("size");
        }
        if !status.is_success() && status.as_u16() != 400 {
            return Err("transfer");
        }
        Ok(body.to_vec())
    };
    let (_, bytes) = try_join(async { connection.await.map_err(|_| "transfer") }, response).await?;
    Ok(bytes)
}

#[tauri::command]
pub async fn inspect_opened_lesson(
    window: WebviewWindow,
    app: AppHandle,
    id: u64,
    progress: Channel<u64>,
) -> Result<tauri::ipc::Response, &'static str> {
    let port = teacher_port(&window, &app)?;
    #[cfg(not(target_os = "macos"))]
    let service = app.state::<Mutex<Option<ServiceKey>>>().lock().map_err(|_| "service")?.clone();
    #[cfg(target_os = "macos")]
    let service = app.try_state::<ServiceKey>().map(|key| key.inner().clone());
    if !cfg!(debug_assertions) && service.is_none() {
        return Err("service");
    }
    let inbox = app.state::<Inbox>();
    let (abort, registration) = AbortHandle::new_pair();
    let (file, size, modified) = {
        let mut docs = inbox.0.lock().map_err(|_| "invalid")?;
        let doc = docs.matching(id).ok_or("invalid")?;
        if doc.active.is_some() {
            return Err("busy");
        }
        let file = doc.file.try_clone().map_err(|_| "invalid-document")?;
        doc.active = Some(abort);
        (file, doc.info.size, doc.modified)
    };
    let transfer = upload(port, service, file, size, modified, move |bytes| {
        let _ = progress.send(bytes);
    });
    let result = Abortable::new(
        tokio::time::timeout(Duration::from_secs(180), transfer),
        registration,
    )
    .await;
    if let Some(doc) = inbox.0.lock().map_err(|_| "invalid")?.matching(id) {
        doc.active = None;
    }
    let bytes = result.map_err(|_| "cancelled")?.map_err(|_| "timeout")??;
    Ok(tauri::ipc::Response::new(bytes))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn native_limit_matches_lesson_transfer_contract() {
        let limits: serde_json::Value =
            serde_json::from_str(include_str!("../../lesson-transfer.json")).unwrap();
        assert_eq!(
            REVIEW_LIMIT as u64,
            limits["maxReviewMiB"].as_u64().unwrap() * 1024 * 1024
        );
        assert_eq!(
            super::LIMIT,
            limits["maxPackageMiB"].as_u64().unwrap() * 1024 * 1024
        );
    }

    #[test]
    fn opening_releases_queue_lock_and_keeps_path_reserved() {
        let dir = tempfile::tempdir().unwrap();
        let first = dir.path().join("first.tafelraum");
        let second = dir.path().join("second.tafelraum");
        fs::write(&second, b"next").unwrap();
        let inbox = Inbox::default();
        assert!(inbox.0.lock().unwrap().push(first.clone()));
        let result = inbox.next_with(|path, _| {
            let mut queue = inbox
                .0
                .try_lock()
                .expect("file provider must not block other opens");
            assert!(!queue.push(path));
            assert!(queue.push(second));
            Err("invalid-document")
        });
        assert_eq!(result, Err("invalid-document"));
        assert!(inbox.0.lock().unwrap().push(first));
        assert_eq!(inbox.next().unwrap().unwrap().size, 4);
    }

    #[test]
    fn proof_is_bound_to_child_and_request() {
        let line = format!("TAFELRAUM_READY 49318 {}\n", "1".repeat(64));
        assert!(ServiceKey::from_ready(&line, 49319).is_none());
        assert!(ServiceKey::from_ready("TAFELRAUM_READY 49318", 49318).is_none());
        let key = ServiceKey::from_ready(&line, 49318).unwrap();
        let nonce = challenge().unwrap();
        let proof: String = hmac::sign(&key.0, nonce.as_bytes())
            .as_ref()
            .iter()
            .map(|b| format!("{b:02x}"))
            .collect();
        assert!(key.verify(&nonce, &proof).is_ok());
        assert!(key.verify(&challenge().unwrap(), &proof).is_err());
        assert!(key.verify(&nonce, "malformed").is_err());
    }

    #[test]
    fn lesson_open_buffers_early_events_and_keeps_documents_separate() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("Übung 1.TAFELRAUM");
        let other = dir.path().join("2.tafelraum");
        fs::write(&path, vec![42; CHUNK + 1]).unwrap();
        fs::write(&other, b"next").unwrap();
        let mut docs = Documents::default();
        assert!(!docs.push("test.tafelraum".into()));
        assert!(!docs.push(dir.path().join("other.pdf")));
        assert!(docs.push(path.clone()));
        assert!(!docs.push(path.clone()));
        assert!(docs.push(other));
        let inbox = Inbox(Mutex::new(docs));
        let first = inbox.next().unwrap().unwrap();
        assert!(!inbox.0.lock().unwrap().push(path.clone()));
        assert_eq!(first.size, CHUNK as u64 + 1);
        let (abort, registration) = AbortHandle::new_pair();
        inbox
            .0
            .lock()
            .unwrap()
            .matching(first.native_id)
            .unwrap()
            .active = Some(abort);
        inbox.0.lock().unwrap().release(first.native_id);
        assert!(registration.handle().is_aborted());
        let next = inbox.next().unwrap().unwrap();
        assert_eq!(next.size, 4);
        inbox.0.lock().unwrap().release(first.native_id);
        assert!(inbox.0.lock().unwrap().matching(next.native_id).is_some());
        inbox.0.lock().unwrap().release(next.native_id);
        assert_eq!(inbox.next().unwrap(), None);
        assert!(inbox.0.lock().unwrap().push(path));
    }
    #[test]
    fn native_upload_streams_only_to_inspection_and_can_rewind_for_a_fresh_review() {
        use std::{
            io::{BufRead, BufReader, Read, Write},
            net::TcpListener,
        };
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("private.tafelraum");
        let bytes: Vec<_> = (0..CHUNK * 3 + 13).map(|i| (i % 251) as u8).collect();
        fs::write(&path, &bytes).unwrap();
        let size = bytes.len() as u64;
        let server = std::thread::spawn(move || {
            for _ in 0..2 {
                let (mut socket, _) = listener.accept().unwrap();
                socket
                    .set_read_timeout(Some(Duration::from_secs(5)))
                    .unwrap();
                let mut reader = BufReader::new(&mut socket);
                let mut headers = String::new();
                while !headers.ends_with("\r\n\r\n") {
                    assert_ne!(reader.read_line(&mut headers).unwrap(), 0);
                }
                assert!(headers.starts_with("POST /api/archive/packages/inspect?id= HTTP/1.1"));
                assert!(headers.to_lowercase().contains("x-tafelraum-package: 1"));
                assert!(!headers.contains("private"));
                let mut received = vec![0; bytes.len()];
                reader.read_exact(&mut received).unwrap();
                assert_eq!(received, bytes);
                socket
                    .write_all(
                        b"HTTP/1.1 200 OK\r\nContent-Length: 2\r\nConnection: close\r\n\r\n{}",
                    )
                    .unwrap();
            }
        });
        let file = File::open(&path).unwrap();
        let modified = file.metadata().unwrap().modified().ok();
        for _ in 0..2 {
            let (send, recv) = std::sync::mpsc::channel();
            let response = tauri::async_runtime::block_on(upload(
                port,
                None,
                file.try_clone().unwrap(),
                size,
                modified,
                move |n| {
                    send.send(n).unwrap();
                },
            ))
            .unwrap();
            assert_eq!(response, b"{}");
            assert_eq!(recv.try_iter().last(), Some(size));
        }
        server.join().unwrap();
        fs::write(&path, b"changed").unwrap();
        assert_eq!(
            tauri::async_runtime::block_on(upload(port, None, file, size, modified, |_| {})),
            Err("invalid-document")
        );
    }

    #[test]
    fn lesson_open_rejects_empty_missing_directory_and_oversize() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("test.tafelraum");
        let inbox = Inbox::default();
        for size in [None, Some(0), Some(LIMIT + 1)] {
            if let Some(n) = size {
                File::create(&path).unwrap().set_len(n).unwrap();
            }
            assert!(inbox.0.lock().unwrap().push(path.clone()));
            let expected = if size == Some(LIMIT + 1) {
                "size"
            } else {
                "invalid-document"
            };
            assert_eq!(inbox.next(), Err(expected));
        }
        let folder = dir.path().join("folder.tafelraum");
        fs::create_dir(&folder).unwrap();
        inbox.0.lock().unwrap().push(folder);
        assert_eq!(inbox.next(), Err("invalid-document"));
    }
}
