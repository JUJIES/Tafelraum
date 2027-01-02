// The renderer supplies neither an archive root nor a filesystem path.
use crate::{
    desktop_release::DesktopRelease,
    lesson_open::{challenge, ServiceKey},
};
use anyhow::{anyhow, ensure, Context, Result};
use archive_container::{self as container, Runtime, SecretString};
use std::{
    fs::{self, File},
    io::{self, BufRead, BufReader, Read, Write},
    net::TcpStream,
    os::unix::fs::{DirBuilderExt, MetadataExt, OpenOptionsExt, PermissionsExt},
    path::{Path, PathBuf},
    process::{Command, Stdio},
    time::Duration,
};
use tauri::{ipc::Channel, Manager, WebviewWindow};
use tauri_plugin_dialog::DialogExt;

const EXT: &str = "tafelraum-backup";

#[derive(serde::Deserialize, Clone, Copy)]
#[serde(rename_all = "lowercase")]
pub enum Action {
    Create,
    Verify,
    Extract,
    Restore,
}

// A live socket is the lease. Closing it (including process death) unblocks
// queued requests. The proof is bound to this service and a fresh challenge.
pub(super) fn acquire(port: u16, key: &ServiceKey) -> Result<TcpStream> {
    let nonce = challenge().map_err(|_| anyhow!("service"))?;
    let mut socket =
        TcpStream::connect_timeout(&([127, 0, 0, 1], port).into(), Duration::from_secs(3))?;
    socket.set_read_timeout(Some(Duration::from_secs(30)))?;
    socket.set_write_timeout(Some(Duration::from_secs(3)))?;
    write!(socket,"POST /api/archive/backup-lock HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nContent-Length: 0\r\nX-Backup-Id: {nonce}\r\nX-Backup-Signature: {}\r\n\r\n",key.sign_backup(&nonce))?;
    let mut reader = BufReader::new((&socket).take(8192));
    let mut line = String::new();
    reader.read_line(&mut line)?;
    ensure!(line.starts_with("HTTP/1.1 200 "), "service");
    let mut verified = false;
    loop {
        line.clear();
        ensure!(reader.read_line(&mut line)? > 0, "service");
        if line == "\r\n" {
            break;
        }
        if let Some((name, value)) = line.split_once(':') {
            if name.eq_ignore_ascii_case("x-backup-proof") {
                key.verify(&format!("locked:{nonce}"), value.trim())
                    .map_err(|_| anyhow!("service"))?;
                verified = true;
            }
        }
    }
    ensure!(verified, "service");
    socket.set_nonblocking(true)?;
    Ok(socket)
}
fn release(socket: TcpStream) -> Result<()> {
    ensure!(
        matches!(socket.peek(&mut [0]),Err(e) if e.kind()==io::ErrorKind::WouldBlock),
        "service"
    );
    drop(socket);
    Ok(())
}

struct Job<'a> {
    scratch: &'a Path,
    destination: &'a Path,
    runtime: &'a Path,
    notify: &'a dyn Fn(&str),
}
impl Job<'_> {
    // Stay on the publication volume for exclusive, atomic renames. Prefer
    // app-owned staging so a restart can remove interrupted plaintext output.
    fn stage_parent(&self) -> Result<&Path> {
        if self.scratch.metadata()?.dev() == self.destination.metadata()?.dev() {
            Ok(self.scratch)
        } else {
            Ok(self.destination)
        }
    }
    fn sync_publication(&self) -> Result<()> {
        File::open(self.destination)?
            .sync_all()
            .context("durability")?;
        if self.stage_parent()? == self.scratch {
            File::open(self.scratch)?.sync_all().context("durability")?;
        }
        Ok(())
    }
}
impl Runtime for Job<'_> {
    fn workspace(&self) -> &Path {
        self.scratch
    }
    fn space(&self, _: &Path, bytes: u64) -> Result<()> {
        ensure!(
            fs2::available_space(self.destination)? >= bytes + (1 << 30),
            "space"
        );
        Ok(())
    }
    fn checkpoint(&self, phase: &str) -> Result<()> {
        if phase == "stream" {
            self.space(self.destination, 0)?
        }
        Ok(())
    }
    fn check(&self, dir: &Path) -> Result<()> {
        let status = Command::new(self.runtime.join("runtime/node"))
            .env_clear()
            .arg("--max-old-space-size=512")
            .arg(self.runtime.join("server/archive-backup-check.mjs"))
            .arg(dir)
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status()?;
        ensure!(status.code() != Some(43), "images");
        ensure!(status.success(), "invalid");
        Ok(())
    }
}

fn create(
    job: &Job,
    root: &Path,
    path: &Path,
    secret: &SecretString,
    mut guard: Option<TcpStream>,
) -> Result<()> {
    let sources = container::scan(root)?;
    let out = tempfile::Builder::new()
        .prefix(".tafelraum-writing-")
        .tempfile_in(job.stage_parent()?)?;
    let snapshot = if container::preflight(job, root, &sources)? {
        match container::snapshot(job, root, &sources) {
            Ok(tmp) => {
                if let Some(socket) = guard.take() {
                    release(socket)?;
                }
                Some(tmp)
            }
            Err(e) if container::unsupported(&e) => None,
            Err(e) => return Err(e),
        }
    } else {
        None
    };
    (job.notify)("packing");
    let inventory = if let Some(tmp) = snapshot {
        let copy = container::scan(tmp.path())?;
        let inventory = container::pack(job, tmp.path(), &copy, out.as_file(), secret)?;
        tmp.close()?;
        inventory
    } else {
        let inventory = container::pack(job, root, &sources, out.as_file(), secret)?;
        if let Some(socket) = guard.take() {
            release(socket)?;
        }
        inventory
    };
    (job.notify)("checking");
    ensure!(
        inventory == container::read(job, out.reopen()?, secret, None)?,
        "invalid"
    );
    out.persist_noclobber(path).map_err(|e| e.error)?;
    job.sync_publication()
}

fn extract(job: &Job, input: File, path: &Path, secret: &SecretString) -> Result<()> {
    let stage = tempfile::Builder::new()
        .prefix(".tafelraum-incoming-")
        .permissions(fs::Permissions::from_mode(0o700))
        .tempdir_in(job.stage_parent()?)?;
    container::read(job, input, secret, Some(stage.path())).context("password")?;
    (job.notify)("checking");
    job.check(stage.path())?;
    crate::archives::validate_root(stage.path()).context("invalid")?;
    use rustix::fs::{renameat_with, RenameFlags, CWD};
    renameat_with(CWD, stage.path(), CWD, path, RenameFlags::NOREPLACE)?;
    let _ = stage.keep();
    job.sync_publication()
}

fn scratch(data: &Path) -> Result<PathBuf> {
    let root = data.join(".archive-backup-v1");
    if !root.try_exists()? {
        fs::DirBuilder::new().mode(0o700).create(&root)?;
    }
    let meta = root.symlink_metadata()?;
    ensure!(
        meta.is_dir() && meta.permissions().mode() & 0o077 == 0,
        "scratch"
    );
    // This private directory is reserved for this worker alone.
    for item in fs::read_dir(&root)? {
        let item = item?;
        let name = item.file_name();
        let name = name.to_string_lossy();
        if item.file_type()?.is_dir()
            && (name.starts_with("snapshot-") || name.starts_with(".tafelraum-incoming-"))
        {
            fs::remove_dir_all(item.path())?;
        } else if item.file_type()?.is_file() && name.starts_with(".tafelraum-writing-") {
            fs::remove_file(item.path())?;
        }
    }
    Ok(root)
}

pub(super) fn recover_scratch(data: &Path) -> Result<()> {
    if data.join(".archive-backup-v1").try_exists()? {
        scratch(data)?;
    }
    Ok(())
}
fn run(
    window: WebviewWindow,
    action: Action,
    name: Option<String>,
    archive_id: Option<String>,
    secret: SecretString,
    progress: Channel<String>,
) -> Result<bool> {
    let _guard = crate::archives::Busy::take(window.app_handle())?;
    let app = window.app_handle();
    let port = app.state::<DesktopRelease>().port;
    ensure!(crate::teacher_ai::teacher(&window, port), "service");
    let data = app.path().app_data_dir()?.canonicalize()?;
    let active = &app
        .try_state::<crate::archives::Active>()
        .context("service")?
        .0;

    let runtime = app.path().resource_dir()?.join("desktop-resources");
    let scratch = scratch(&data)?;
    let picker = || window.dialog().file().set_parent(&window);
    let source = if matches!(action, Action::Create) {
        let id = archive_id.as_deref().context("invalid")?;
        Some(crate::archives::backup_source(&data, active, id)?)
    } else {
        None
    };
    let mut input = None;
    if !matches!(action, Action::Create) {
        let Some(chosen) = picker()
            .add_filter("Tafelraum", &[EXT])
            .blocking_pick_file()
        else {
            return Ok(false);
        };
        let path = chosen.into_path()?;
        ensure!(path.symlink_metadata()?.is_file(), "invalid");
        input = Some(
            File::options()
                .read(true)
                .custom_flags(
                    (rustix::fs::OFlags::NOFOLLOW | rustix::fs::OFlags::NONBLOCK).bits() as i32,
                )
                .open(path)?,
        );
    }
    if matches!(action, Action::Restore) {
        crate::archives::restore(&data, active, name.as_deref().context("name")?, |path| {
            let notify = |phase: &str| {
                let _ = progress.send(phase.to_owned());
            };
            let job = Job {
                scratch: &scratch,
                destination: path.parent().context("destination")?,
                runtime: &runtime,
                notify: &notify,
            };
            notify("extracting");
            extract(&job, input.context("input")?, path, &secret)
        })?;
        return Ok(true);
    }
    let path = match action {
        Action::Restore => unreachable!(),
        Action::Verify => data.join("verify"),
        Action::Extract => {
            let Some(dir) = picker().blocking_pick_folder() else {
                return Ok(false);
            };
            dir.into_path()?.join("Unterrichtsarchiv")
        }
        Action::Create => {
            let label: String = source
                .as_ref()
                .context("invalid")?
                .1
                .chars()
                .take(50)
                .map(|c| {
                    if c.is_alphanumeric() || matches!(c, ' ' | '-' | '_') {
                        c
                    } else {
                        '-'
                    }
                })
                .collect();
            let Some(file) = picker()
                .add_filter("Tafelraum", &[EXT])
                .set_file_name(format!("{label}.{EXT}"))
                .blocking_save_file()
            else {
                return Ok(false);
            };
            let file = file.into_path()?;
            ensure!(file.extension().is_some_and(|ext| ext == EXT), "extension");
            file
        }
    };
    let destination = path.parent().context("destination")?.canonicalize()?;
    let path = destination.join(path.file_name().context("destination")?);
    if !matches!(action, Action::Verify) {
        ensure!(!destination.starts_with(&data), "destination");
        ensure!(!path.try_exists()?, "exists");
    }
    let notify = |phase: &str| {
        let _ = progress.send(phase.to_owned());
    };
    let job = Job {
        scratch: &scratch,
        destination: &destination,
        runtime: &runtime,
        notify: &notify,
    };
    match action {
        Action::Restore => unreachable!(),
        Action::Create => {
            let (root, _) = source.context("invalid")?;
            notify("snapshot");
            // Busy prevents activation of an idle source throughout the job.
            let lease = if archive_id.as_deref() == Some(active.as_str()) {
                ensure!(
                    app.try_state::<crate::ServerProcess>()
                        .is_some_and(|server| server.0.lock().is_ok_and(|mut slot| slot
                            .as_mut()
                            .is_some_and(|child| matches!(child.child.try_wait(), Ok(None))))),
                    "service"
                );
                let key = app.try_state::<ServiceKey>().context("service")?;
                Some(acquire(port, &key).context("service")?)
            } else {
                None
            };
            create(&job, &root, &path, &secret, lease)?;
        }
        Action::Verify => {
            notify("checking");
            container::read(&job, input.unwrap(), &secret, None).context("password")?;
        }
        Action::Extract => {
            notify("extracting");
            extract(&job, input.unwrap(), &path, &secret)?;
        }
    }
    Ok(true)
}

#[tauri::command]
pub async fn archive_backup(
    window: WebviewWindow,
    action: Action,
    name: Option<String>,
    archive_id: Option<String>,
    password: String,
    progress: Channel<String>,
) -> Result<bool, String> {
    if password.chars().count() < 12 || password.len() > 1024 {
        return Err("length".into());
    }
    let secret = SecretString::from(password);
    tauri::async_runtime::spawn_blocking(move || {
        run(window, action, name, archive_id, secret, progress)
    })
    .await
    .map_err(|_| "failure".to_string())?
    .map_err(|err| {
        for code in [
            "duplicate",
            "space",
            "exists",
            "destination",
            "extension",
            "images",
            "invalid",
            "busy",
            "service",
            "durability",
            "password",
        ] {
            if err.chain().any(|e| e.to_string() == code) {
                return code.to_string();
            }
        }
        "failure".into()
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::os::unix::fs::symlink;
    struct Server(std::process::Child);
    impl Drop for Server {
        fn drop(&mut self) {
            let _ = self.0.kill();
            let _ = self.0.wait();
        }
    }
    #[test]
    fn interrupted_private_staging_is_removed_before_startup() -> Result<()> {
        let dir = tempfile::tempdir()?;
        let root = scratch(dir.path())?;
        for name in ["snapshot-test", ".tafelraum-incoming-test"] {
            fs::create_dir(root.join(name))?;
            fs::write(root.join(name).join("archive.json"), b"incomplete")?;
        }
        fs::write(root.join(".tafelraum-writing-test"), b"temporary")?;
        fs::write(dir.path().join(".tafelraum-writing-unrelated"), b"keep")?;
        recover_scratch(dir.path())?;
        recover_scratch(dir.path())?;
        assert_eq!(fs::read_dir(root)?.count(), 0);
        assert!(dir.path().join(".tafelraum-writing-unrelated").is_file());
        Ok(())
    }
    #[test]
    fn desktop_roundtrip_and_exclusive_publication() -> Result<()> {
        let dir = tempfile::tempdir()?;
        let tmp = dir.path().canonicalize()?;
        let root = tmp.join("unterrichtsarchiv");
        let web = tmp.join("web");
        fs::create_dir(&web)?;
        fs::write(web.join("index.html"), "test")?;
        let app = Path::new(env!("CARGO_MANIFEST_DIR")).parent().unwrap();
        symlink(app, tmp.join("server"))?;
        fs::create_dir(tmp.join("runtime"))?;
        let node = Command::new("node")
            .args(["-p", "process.execPath"])
            .output()?;
        symlink(
            String::from_utf8(node.stdout)?.trim(),
            tmp.join("runtime/node"),
        )?;
        let mut server = Server(
            Command::new("node")
                .arg(app.join("desktop-server.mjs"))
                .arg("--web-root")
                .arg(&web)
                .arg("--archive-root")
                .arg(&root)
                .arg("--parent-pid")
                .arg(std::process::id().to_string())
                .args([
                    "--lesson-session",
                    "pipe",
                    "--native-ai-channel",
                    "disabled",
                ])
                .stdout(Stdio::piped())
                .spawn()?,
        );
        let mut line = String::new();
        BufReader::new(server.0.stdout.take().unwrap()).read_line(&mut line)?;
        let port = line.split_whitespace().nth(1).context("port")?.parse()?;
        let key = ServiceKey::from_ready(&line, port).context("key")?;
        let scratch = scratch(&tmp)?;
        let job = Job {
            scratch: &scratch,
            destination: &tmp,
            runtime: &tmp,
            notify: &|_| {},
        };
        let file = tmp.join("test.tafelraum-backup");
        let secret = SecretString::from("synthetic passphrase".to_string());
        let chat = "_private/lesson-agent/conversations/8b7c780b-e358-4b54-a103-21820caf71ab.json";
        fs::create_dir_all(root.join(chat).parent().unwrap())?;
        let record=br#"{"schemaVersion":2,"id":"8b7c780b-e358-4b54-a103-21820caf71ab","title":"Synthetic A","status":"active","revision":1,"draftVersion":1,"messages":[{"question":"Q","answer":"A"}]}"#;
        fs::write(root.join(chat), record)?;
        fs::create_dir_all(root.join("_private/lesson-agent/native-threads"))?;
        fs::write(
            root.join("_private/lesson-agent/native-threads/local"),
            b"local",
        )?;
        let material = "faecher/subject-start/reihen/series-start/stunden/lesson-start/material";
        let names = [
            format!("{material}/Wer bin ich?.pdf"),
            format!("{material}/.history/removed-materials/CON *?.pdf"),
        ];
        for name in &names {
            fs::create_dir_all(root.join(name).parent().unwrap())?;
            fs::write(root.join(name), b"synthetic pdf")?;
        }
        let lease = acquire(port, &key)?;
        assert!(acquire(port, &key).is_err());
        create(&job, &root, &file, &secret, Some(lease))?;
        crate::archives::launch(&tmp, &tmp)?;

        let catalog = fs::read(root.join("archive.json"))?;
        let mut bytes = fs::read(&file)?;
        let damaged = tmp.join("truncated.tafelraum-backup");
        bytes.truncate(bytes.len() / 2);
        fs::write(&damaged, bytes)?;
        assert!(crate::archives::restore(&tmp, "main", "Damaged", |path| {
            extract(&job, File::open(&damaged)?, path, &secret)
        })
        .is_err());
        assert_eq!(crate::archives::launch(&tmp, &tmp)?, "main");
        assert_eq!(fs::read(root.join("archive.json"))?, catalog);
        fs::write(root.join("archive.json"), b"later")?;
        assert!(container::read(
            &job,
            File::open(&file)?,
            &SecretString::from("wrong password".to_string()),
            None
        )
        .is_err());
        let mut published = None;
        assert_eq!(
            crate::archives::launch(&tmp, &tmp)?,
            crate::archives::RECOVERY
        );
        crate::archives::restore(&tmp, crate::archives::RECOVERY, "Restored", |path| {
            extract(&job, File::open(&file)?, path, &secret)?;
            published = Some(path.to_path_buf());
            Ok(())
        })?;
        let restored = published.unwrap();
        for name in &names {
            assert_eq!(fs::read(restored.join(name))?, b"synthetic pdf");
        }
        assert_eq!(fs::read(restored.join(chat))?, record);
        assert!(!restored
            .join("_private/lesson-agent/native-threads")
            .exists());
        assert_ne!(root.parent(), restored.parent());
        assert_eq!(catalog, fs::read(restored.join("archive.json"))?);
        assert_eq!(fs::read(root.join("archive.json"))?, b"later");
        let id = restored
            .parent()
            .unwrap()
            .file_name()
            .unwrap()
            .to_str()
            .unwrap();
        let (idle, _) = crate::archives::backup_source(&tmp, crate::archives::RECOVERY, id)?;
        let second = tmp.join("idle.tafelraum-backup");
        create(&job, &idle, &second, &secret, None)?;
        assert_eq!(fs::read(root.join("archive.json"))?, b"later");
        fs::write(root.join("archive.json"), &catalog)?;
        let mut recovered = None;
        crate::archives::simulate_trash_and_return(&tmp, id, || {
            assert_eq!(crate::archives::launch(&tmp, &tmp)?, "main");
            crate::archives::restore(&tmp, "main", "Restored", |path| {
                extract(&job, File::open(&second)?, path, &secret)?;
                recovered = Some(path.to_path_buf());
                Ok(())
            })?;
            assert!(!restored.try_exists()?);
            Ok(())
        })?;
        let copy = recovered.unwrap();
        assert_ne!(copy, restored);
        fs::remove_file(second)?;
        assert_eq!(fs::read(copy.join(chat))?, record);
        assert_eq!(fs::read(copy.join("archive.json"))?, catalog);
        crate::archives::open_restored(&tmp, &copy)?;
        assert_eq!(fs::read(restored.join(chat))?, record);
        fs::write(restored.join("marker"), "keep")?;
        assert!(extract(&job, File::open(&file)?, &restored, &secret).is_err());
        assert_eq!(fs::read(restored.join("marker"))?, b"keep");
        fs::remove_file(file)?;
        crate::archives::open_restored(&tmp, &restored)?;
        assert_eq!(catalog, fs::read(restored.join("archive.json"))?);
        Ok(())
    }
}
