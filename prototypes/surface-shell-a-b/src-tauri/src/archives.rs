// One service per process. Persist only app-generated IDs, never paths from the renderer.
use crate::{
    archive_backup::acquire,
    desktop_release::DesktopRelease,
    lesson_open::{challenge, ServiceKey},
    persistence_exit::{self, PersistenceExit},
};
use anyhow::{anyhow, ensure, Context, Result};
use serde::{Deserialize, Serialize};
use std::{
    fs::{self, File},
    os::unix::fs::DirBuilderExt,
    path::{Path, PathBuf},
    process::Command,
    sync::atomic::Ordering,
};
use tauri::{AppHandle, Manager, WebviewWindow};

#[derive(Serialize, Deserialize, Clone)]
pub struct Entry {
    id: String,
    name: String,
}
#[derive(Serialize, Deserialize, Clone)]
pub struct Registry {
    version: u8,
    active: String,
    entries: Vec<Entry>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    trashed: Vec<Trashed>,
    pending: Option<String>,
    starting: bool,
    adding: Option<Entry>,
}
#[derive(Serialize, Deserialize, Clone)]
struct Trashed {
    id: String,
    token: String,
    inode: u64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    label: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    trash_name: Option<String>,
}
#[derive(Serialize)]
pub struct ArchiveList {
    active: String,
    entries: Vec<Entry>,
}
pub struct Active(pub String);
pub const RECOVERY: &str = "recovery";
const INDEX: &str = "archives.json";
const MIRROR: &str = "archives.mirror.json";
fn valid(id: &str) -> bool {
    id == "main"
        || (id.len() == 64
            && id
                .bytes()
                .all(|c| c.is_ascii_digit() || matches!(c, b'a'..=b'f')))
}
fn directory(p: &Path) -> Result<()> {
    ensure!(p.symlink_metadata()?.is_dir(), "directory");
    Ok(())
}
pub(super) fn root(data: &Path, id: &str) -> Result<PathBuf> {
    ensure!(valid(id), "id");
    if id == "main" {
        return Ok(data.join("unterrichtsarchiv"));
    }
    let base = data.join("archives");
    directory(&base)?;
    // A companion may keep its workspace beside the lesson store.
    // Give each archive its own parent, including archives restored from a backup.
    let profile = base.join(id);
    directory(&profile)?;
    Ok(profile.join("unterrichtsarchiv"))
}
pub(super) fn backup_source(data: &Path, active: &str, id: &str) -> Result<(PathBuf, String)> {
    let r = Registry::read(data)?;
    ensure!(
        r.pending.is_none() && !r.starting && r.adding.is_none(),
        "busy"
    );
    ensure!(
        if active == RECOVERY {
            id != r.active
        } else {
            active == r.active
        },
        "service"
    );
    ensure!(r.visible(id), "invalid");
    let entry = r.entries.iter().find(|e| e.id == id).context("invalid")?;
    Ok((checked(data, id).context("invalid")?, entry.name.clone()))
}

pub fn checked(data: &Path, id: &str) -> Result<PathBuf> {
    let p = root(data, id)?;
    validate_root(&p)?;
    Ok(p)
}
// Keep the boot gate aligned with validCatalogShape in catalog-hierarchy.mjs.
// Older trash records may contain just the kind and ID.
fn valid_ids(value: &serde_json::Value) -> bool {
    value.as_array().is_some_and(|ids| {
        ids.iter()
            .all(|id| id.as_str().is_some_and(|s| !s.is_empty()))
    })
}
pub(super) fn validate_root(p: &Path) -> Result<()> {
    directory(p)?;
    let file = p.join("archive.json");
    ensure!(file.symlink_metadata()?.is_file(), "missing");
    let doc: serde_json::Value = serde_json::from_slice(&fs::read(file)?)?;
    ensure!(
        doc["format"] == "tafelraum-unterrichtsarchiv"
            && doc["schemaVersion"] == 1
            && doc["catalog"]["lessons"].is_array()
            && doc["classes"].is_array()
            && doc["catalog"]["version"] == 1
            && valid_ids(&doc["catalog"]["hiddenLessonIds"])
            && doc["catalog"]["trash"]
                .as_array()
                .is_some_and(|items| items.iter().all(|item| matches!(
                    item["kind"].as_str(),
                    Some("class" | "subject" | "series" | "lesson")
                ) && item["id"]
                    .as_str()
                    .is_some_and(|id| !id.is_empty())))
            && ["subjects", "series"]
                .iter()
                .all(|key| doc["catalog"][*key].is_array())
            && [
                "subjectOrderByClassId",
                "seriesOrderBySubjectId",
                "lessonOrderBySeriesId"
            ]
            .iter()
            .all(|key| doc["catalog"][*key]
                .as_object()
                .is_some_and(|map| map.values().all(valid_ids))),
        "invalid"
    );
    Ok(())
}
fn atomic(data: &Path, name: &str, r: &Registry) -> Result<()> {
    let mut tmp = tempfile::NamedTempFile::new_in(data)?;
    serde_json::to_writer(&mut tmp, r)?;
    tmp.as_file().sync_all()?;
    tmp.persist(data.join(name))?;
    File::open(data)?.sync_all()?;
    Ok(())
}
fn mac_trash(path: &Path) -> Result<PathBuf> {
    use objc2_foundation::{NSFileManager, NSURL};
    let url = NSURL::from_directory_path(path).context("trash")?;
    let mut dest = None;
    NSFileManager::defaultManager()
        .trashItemAtURL_resultingItemURL_error(&url, Some(&mut dest))
        .map_err(|_| anyhow!("trash"))?;
    dest.and_then(|url| url.to_file_path()).context("trash")
}

fn move_exclusive(from: &Path, to: &Path) -> Result<()> {
    use rustix::fs::{renameat_with, RenameFlags, CWD};
    renameat_with(CWD, from, CWD, to, RenameFlags::NOREPLACE)?;
    File::open(to.parent().context("parent")?)?.sync_all()?;
    Ok(())
}

fn trash_label(name: &str) -> String {
    name.chars()
        .take(36)
        .map(|c| {
            if c.is_alphanumeric() || matches!(c, ' ' | '_' | '-') {
                c
            } else {
                '-'
            }
        })
        .collect()
}
impl Trashed {
    fn staged(&self, root: &Path) -> PathBuf {
        let label = self
            .label
            .as_deref()
            .map(|name| format!("{} - ", trash_label(name)))
            .unwrap_or_default();
        // Old entries used the entire token without a human-readable label.
        let suffix = if self.label.is_some() {
            &self.token[..16]
        } else {
            &self.token
        };
        root.with_file_name(format!("Tafelraum-{label}{suffix}"))
    }
    fn returned(&self, source: &Path) -> PathBuf {
        let staged = self.staged(source);
        if let Some(name) = &self.trash_name {
            if name.starts_with("Tafelraum-") && !name.contains('/') && !self.matches(&staged) {
                let renamed = source.with_file_name(name);
                if self.matches(&renamed) {
                    return renamed;
                }
            }
        }
        staged
    }
    fn matches(&self, path: &Path) -> bool {
        use std::os::unix::fs::MetadataExt;
        path.symlink_metadata()
            .is_ok_and(|m| m.is_dir() && m.ino() == self.inode)
    }
}

impl Registry {
    fn visible(&self, id: &str) -> bool {
        self.contains(id) && !self.trashed.iter().any(|e| e.id == id)
    }
    // Never pass private recovery metadata or removed entries to the webview.
    fn for_window(mut self) -> ArchiveList {
        self.entries
            .retain(|e| !self.trashed.iter().any(|t| t.id == e.id));
        ArchiveList {
            active: self.active,
            entries: self.entries,
        }
    }
    fn trash(
        &mut self,
        data: &Path,
        id: &str,
        name: &str,
        send: impl FnOnce(&Path) -> Result<PathBuf>,
    ) -> Result<PathBuf> {
        use std::os::unix::fs::MetadataExt;
        ensure!(
            self.visible(id)
                && id != self.active
                && self.pending.is_none()
                && !self.starting
                && self.adding.is_none(),
            "invalid"
        );
        ensure!(
            self.entries.iter().any(|e| e.id == id && e.name == name),
            "invalid"
        );
        checked(data, &self.active)?;
        let source = checked(data, id)?;
        let marker = Trashed {
            id: id.into(),
            token: challenge().map_err(|_| anyhow!("random"))?,
            inode: source.symlink_metadata()?.ino(),
            label: Some(trash_label(name)),
            trash_name: None,
        };
        let staged = marker.staged(&source);
        self.trashed.push(marker);
        // Persist both recovery copies before moving anything. Never replay a delete on startup.
        atomic(data, INDEX, self)?;
        atomic(data, MIRROR, self)?;
        let result = move_exclusive(&source, &staged).and_then(|_| send(&staged));
        if let Ok(actual) = &result {
            if actual.file_name() != staged.file_name() {
                // Recognise Finder returns at the original parent without reading the system Trash.
                self.trashed.last_mut().context("trash")?.trash_name = actual
                    .file_name()
                    .and_then(|s| s.to_str())
                    .map(str::to_owned);
                self.save(data)?;
            }
        } else {
            self.reconcile_trash(data)?;
        }
        result
    }
    fn reconcile_trash(&mut self, data: &Path) -> Result<()> {
        let mut changed = false;
        for i in (0..self.trashed.len()).rev() {
            let marker = &self.trashed[i];
            let Ok(source) = root(data, &marker.id) else {
                continue;
            };
            let staged = marker.returned(&source);
            // Finder Put Back and an interrupted move leave the same unique folder.
            if marker.matches(&staged) {
                if source.try_exists().unwrap_or(true)
                    || validate_root(&staged).is_err()
                    || move_exclusive(&staged, &source).is_err()
                {
                    continue;
                }
            }
            if !marker.matches(&source) || checked(data, &marker.id).is_err() {
                continue;
            }
            let entry = self
                .entries
                .iter()
                .find(|e| e.id == marker.id)
                .context("registry")?;
            if self.name(&entry.name, &entry.id).is_err() {
                let prefix: String = entry.name.chars().take(68).collect();
                let n = (2..=self.entries.len() + 2)
                    .find(|n| self.name(&format!("{prefix} ({n})"), &entry.id).is_ok())
                    .context("name")?;
                self.entries
                    .iter_mut()
                    .find(|e| e.id == marker.id)
                    .context("registry")?
                    .name = format!("{prefix} ({n})");
            }
            self.trashed.remove(i);
            changed = true;
        }
        if changed {
            self.save(data)?;
        }
        Ok(())
    }

    fn contains(&self, id: &str) -> bool {
        self.entries.iter().any(|e| e.id == id)
    }
    fn save(&self, data: &Path) -> Result<()> {
        atomic(data, INDEX, self)?;
        // The atomic index is the commit point. Never report a cancelled
        // change just because its redundant copy could not be refreshed.
        if atomic(data, MIRROR, self).is_err() {
            eprintln!("Archive registry mirror unavailable");
        }
        Ok(())
    }
    fn read(data: &Path) -> Result<Self> {
        let load = |name: &str| -> Result<Self> {
            let p = data.join(name);
            ensure!(p.symlink_metadata()?.is_file(), "registry");
            let value: serde_json::Value = serde_json::from_slice(&fs::read(p)?)?;
            // Check the version before decoding fields that may change in a later release.
            ensure!(value["version"] == 1, "unsupported");
            let r: Self = serde_json::from_value(value)?;
            let mut ids = std::collections::HashSet::new();
            ensure!(
                r.contains("main")
                    && r.visible(&r.active)
                    && r.trashed
                        .iter()
                        .all(|t| r.contains(&t.id) && t.token.len() == 64 && valid(&t.token))
                    && r.entries.iter().all(|e| valid(&e.id) && ids.insert(&e.id))
                    && r.pending.as_ref().is_none_or(|id| r.visible(id))
                    && r.adding
                        .as_ref()
                        .is_none_or(|e| valid(&e.id) && !r.contains(&e.id)),
                "registry"
            );
            Ok(r)
        };
        let r = match load(INDEX) {
            Ok(r) => r,
            Err(e) => {
                let absent = e
                    .downcast_ref::<std::io::Error>()
                    .is_some_and(|err| err.kind() == std::io::ErrorKind::NotFound);
                if !absent && !e.is::<serde_json::Error>() && e.to_string() != "registry" {
                    return Err(e);
                }
                let mut last = load(MIRROR)?;
                ensure!(last.version == 1, "unsupported");
                // A mirror may be one write behind. Never replay a switch.
                last.pending = None;
                last.starting = false;
                if !absent {
                    let original = data.join(INDEX);
                    ensure!(original.symlink_metadata()?.is_file(), "registry");
                    let suffix = challenge().map_err(|_| anyhow!("random"))?;
                    fs::hard_link(
                        original,
                        data.join(format!("archives.damaged-{suffix}.json")),
                    )?;
                    File::open(data)?.sync_all()?;
                }
                last.save(data)?;
                last
            }
        };
        ensure!(r.version == 1, "unsupported");
        Ok(r)
    }
    fn resolve_add(&mut self, data: &Path) -> Result<()> {
        if let Some(e) = self.adding.take() {
            let profile = data.join("archives").join(&e.id);
            if checked(data, &e.id).is_ok() {
                self.entries.push(e)
            } else if directory(&data.join("archives")).is_ok() && directory(&profile).is_ok() {
                // An invalid, interrupted publication must not poison boot. Keep all files.
                // Only an empty reservation can be removed.
                let _ = fs::remove_dir(profile);
            }
            self.save(data)?;
        }
        Ok(())
    }
    fn name(&self, name: &str, except: &str) -> Result<String> {
        let s = name.trim();
        ensure!(
            !s.is_empty() && s.chars().count() <= 80 && !s.chars().any(char::is_control),
            "name"
        );
        ensure!(
            !self.entries.iter().any(|e| e.id != except
                && !self.trashed.iter().any(|t| t.id == e.id)
                && e.name.to_lowercase() == s.to_lowercase()),
            "duplicate"
        );
        Ok(s.into())
    }
    fn add(
        &mut self,
        data: &Path,
        name: &str,
        publish: impl FnOnce(&Path) -> Result<()>,
    ) -> Result<()> {
        let name = self.name(name, "")?;
        let base = data.join("archives");
        if !base.try_exists()? {
            fs::DirBuilder::new().mode(0o700).create(&base)?
        }
        let id = challenge().map_err(|_| anyhow!("random"))?;
        directory(&base)?;
        fs::DirBuilder::new().mode(0o700).create(base.join(&id))?;
        File::open(&base)?.sync_all()?;
        let path = root(data, &id)?;
        ensure!(!path.try_exists()?, "exists");
        self.adding = Some(Entry {
            id: id.clone(),
            name,
        });
        self.save(data)?;
        let result = publish(&path);
        self.resolve_add(data)?;
        result?;
        ensure!(self.visible(&id), "invalid");
        Ok(())
    }
    fn request(&mut self, data: &Path, id: &str) -> Result<()> {
        ensure!(
            self.visible(id) && id != self.active && self.pending.is_none(),
            "id"
        );
        checked(data, id)?;
        self.pending = Some(id.into());
        self.save(data)
    }
    fn boot(&mut self, data: &Path) -> Result<String> {
        self.resolve_add(data)?;
        if let Some(id) = self.pending.clone() {
            if !self.starting && checked(data, &id).is_ok() {
                self.starting = true;
                self.save(data)?;
                return Ok(id);
            }
            self.pending = None;
            self.starting = false;
            self.save(data)?;
        }
        if checked(data, &self.active).is_err() {
            return Ok(RECOVERY.into());
        }
        Ok(self.active.clone())
    }
    fn confirm(&mut self, data: &Path, id: &str) -> Result<()> {
        if self.active != id {
            ensure!(
                self.starting && self.pending.as_deref() == Some(id),
                "startup"
            );
            self.active = id.into();
            self.pending = None;
            self.starting = false;
            self.save(data)?;
        }
        Ok(())
    }
}
fn initialize(runtime: &Path, path: &Path) -> Result<()> {
    use rustix::fs::{renameat_with, RenameFlags, CWD};
    let parent = path.parent().context("parent")?;
    let stage = tempfile::Builder::new()
        .prefix(".initial-")
        .tempdir_in(parent)?;
    let status = Command::new(runtime.join("runtime/node"))
        .arg(runtime.join("server/desktop-server.mjs").canonicalize()?)
        .arg("--initialize-archive")
        .arg(stage.path())
        .env_remove("NODE_OPTIONS")
        .env_remove("NODE_PATH")
        .status()?;
    ensure!(status.success(), "init");
    File::open(stage.path().join("archive.json"))?.sync_all()?;
    renameat_with(CWD, stage.path(), CWD, path, RenameFlags::NOREPLACE)?;
    File::open(parent)?.sync_all()?;
    Ok(())
}
pub fn launch(data: &Path, runtime: &Path) -> Result<String> {
    if !data.join(INDEX).try_exists()? && !data.join(MIRROR).try_exists()? {
        ensure!(!data.join("archives").try_exists()?, "registry missing");
        let p = root(data, "main")?;
        if !p.try_exists()? {
            initialize(runtime, &p)?
        }
        Registry {
            version: 1,
            active: "main".into(),
            trashed: Vec::new(),
            entries: vec![Entry {
                id: "main".into(),
                name: "Mein Unterrichtsarchiv".into(),
            }],
            pending: None,
            starting: false,
            adding: None,
        }
        .save(data)?;
    }
    Registry::read(data)?.boot(data)
}
#[cfg(test)]
pub fn simulate_trash_and_return(
    data: &Path,
    id: &str,
    while_removed: impl FnOnce() -> Result<()>,
) -> Result<()> {
    let mut r = Registry::read(data)?;
    let source = checked(data, id)?;
    let name = r.entries.iter().find(|e| e.id == id).unwrap().name.clone();
    let bin = data.join("synthetic-trash");
    r.trash(data, id, &name, |stage| {
        move_exclusive(stage, &bin)?;
        Ok(bin.clone())
    })?;
    assert!(!source.try_exists()?);
    while_removed()?;
    let mut r = Registry::read(data)?;
    move_exclusive(&bin, &r.trashed.last().unwrap().staged(&source))?;
    r.reconcile_trash(data)?;
    assert!(r.visible(id));
    Ok(())
}
#[cfg(test)]
pub fn open_restored(data: &Path, path: &Path) -> Result<()> {
    let mut r = Registry::read(data)?;
    let id = r
        .entries
        .iter()
        .find(|e| root(data, &e.id).is_ok_and(|p| p == path))
        .context("missing restore")?
        .id
        .clone();
    r.request(data, &id)?;
    assert_eq!(launch(data, data)?, id);
    ready(data, &id)?;
    assert_eq!(launch(data, data)?, id);
    Ok(())
}
#[cfg(test)]
pub fn ready(data: &Path, id: &str) -> Result<()> {
    Registry::read(data)?.confirm(data, id)
}
pub fn restore(
    data: &Path,
    active: &str,
    name: &str,
    publish: impl FnOnce(&Path) -> Result<()>,
) -> Result<()> {
    let mut r = Registry::read(data)?;
    ensure!(active == RECOVERY || r.active == active, "active");
    r.resolve_add(data)?;
    r.add(data, name, publish)
}
// Share the same exclusion as quit and updater install. Never hold a mutex across await.
pub struct Busy(AppHandle);
impl Busy {
    pub fn take(app: &AppHandle) -> Result<Self> {
        ensure!(
            !app.state::<PersistenceExit>()
                .busy
                .swap(true, Ordering::SeqCst),
            "busy"
        );
        Ok(Self(app.clone()))
    }
}
impl Drop for Busy {
    fn drop(&mut self) {
        self.0
            .state::<PersistenceExit>()
            .busy
            .store(false, Ordering::SeqCst)
    }
}

#[tauri::command]
pub async fn manage_archives(
    window: WebviewWindow,
    action: String,
    id: String,
    name: String,
) -> Result<ArchiveList, String> {
    let app = window.app_handle().clone();
    let port = app.state::<DesktopRelease>().port;
    let confirming = action == "ready";
    if !crate::teacher_ai::teacher_origin(&window, port)
        || (!confirming && action != "list" && !window.is_focused().unwrap_or(false))
    {
        return Err("service".into());
    }
    let _busy = Busy::take(&app).map_err(|_| "busy")?;
    let active = app.try_state::<Active>().ok_or("service")?.0.clone();
    let data = app.path().app_data_dir().map_err(|_| "service")?;
    let runtime = app
        .path()
        .resource_dir()
        .map_err(|_| "service")?
        .join("desktop-resources");
    let switching = action == "open";
    let rescue = active == RECOVERY;
    if switching && !rescue {
        persistence_exit::flush(&app)
            .await
            .map_err(|_| "switchStopped")?
    }
    let worker = app.clone();
    let result = tauri::async_runtime::spawn_blocking(move || -> Result<ArchiveList> {
        let mut r = Registry::read(&data)?;
        if confirming {
            ensure!(!rescue && active == id, "active");
            r.confirm(&data, &active)?;
            return Ok(r.for_window());
        }
        ensure!(active == RECOVERY || r.active == active, "active");
        r.resolve_add(&data)?;
        r.reconcile_trash(&data)?;
        match action.as_str() {
            "list" => {}
            "create" => r.add(&data, &name, |p| initialize(&runtime, p))?,
            "trash" => {
                ensure!(!rescue, "service");
                r.trash(&data, &id, &name, mac_trash).context("trash")?;
            }
            "rename" => {
                ensure!(r.visible(&id), "invalid");
                let name = r.name(&name, &id)?;
                r.entries
                    .iter_mut()
                    .find(|e| e.id == id)
                    .context("id")?
                    .name = name;
                r.save(&data)?
            }
            "open" => {
                let key = worker.try_state::<ServiceKey>().context("service")?;
                let _lease = if rescue {
                    None
                } else {
                    Some(acquire(port, &key)?)
                };
                r.request(&data, &id)?;
                crate::stop_local_server(&worker);
            }
            _ => return Err(anyhow!("action")),
        }
        Ok(r.for_window())
    })
    .await
    .unwrap_or_else(|_| Err(anyhow!("worker")));
    if switching {
        if result.is_ok() {
            app.state::<PersistenceExit>()
                .approved
                .store(true, Ordering::SeqCst);
            app.restart()
        }
        persistence_exit::release(&app);
    }
    result.map_err(|e| {
        if e.to_string() == "trash" {
            "trash".into()
        } else if e.to_string() == "duplicate" {
            "duplicate".into()
        } else {
            "failure".into()
        }
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::os::unix::fs::symlink;
    fn fixture() -> Result<tempfile::TempDir> {
        let t = tempfile::tempdir()?;
        let data = t.path();
        symlink(
            Path::new(env!("CARGO_MANIFEST_DIR")).parent().unwrap(),
            data.join("server"),
        )?;
        fs::create_dir(data.join("runtime"))?;
        symlink(
            String::from_utf8(
                Command::new("node")
                    .args(["-p", "process.execPath"])
                    .output()?
                    .stdout,
            )?
            .trim(),
            data.join("runtime/node"),
        )?;
        Ok(t)
    }
    #[test]
    fn boot_rejects_broken_catalog_lists() -> Result<()> {
        let t = fixture()?;
        let d = t.path();
        launch(d, d)?;
        let path = checked(d, "main")?.join("archive.json");
        let original: serde_json::Value = serde_json::from_slice(&fs::read(&path)?)?;
        for (key, value) in [
            ("trash", serde_json::json!([null])),
            ("trash", serde_json::json!([{"kind":"lesson"}])),
            ("hiddenLessonIds", serde_json::json!([42])),
            (
                "lessonOrderBySeriesId",
                serde_json::json!({"series-start":[null]}),
            ),
        ] {
            let mut bad = original.clone();
            bad["catalog"][key] = value;
            fs::write(&path, serde_json::to_vec(&bad)?)?;
            assert_eq!(launch(d, d)?, RECOVERY);
        }
        Ok(())
    }
    #[test]
    fn failed_restore_never_blocks_an_existing_archive() -> Result<()> {
        let t = fixture()?;
        let d = t.path();
        launch(d, d)?;
        let original = fs::read(checked(d, "main")?.join("archive.json"))?;
        let mut bad: serde_json::Value = serde_json::from_slice(&original)?;
        bad["catalog"]["subjectOrderByClassId"] = serde_json::json!([]);
        let invalid = serde_json::to_vec(&bad)?;
        // Simulate process death after publication, before the registry commit.
        for bytes in [&invalid[..], b"{".as_slice()] {
            let mut r = Registry::read(d)?;
            let id = challenge().unwrap();
            let folder = d.join("archives").join(&id).join("unterrichtsarchiv");
            fs::create_dir_all(&folder)?;
            fs::write(folder.join("archive.json"), bytes)?;
            assert!(validate_root(&folder).is_err());
            r.adding = Some(Entry {
                id,
                name: "Interrupted".into(),
            });
            r.save(d)?;
            for _ in 0..2 {
                assert_eq!(launch(d, d)?, "main");
                let r = Registry::read(d)?;
                assert!(r.adding.is_none());
                assert_eq!(r.entries.len(), 1);
                assert_eq!(fs::read(folder.join("archive.json"))?, bytes);
            }
        }
        let mut r = Registry::read(d)?;
        assert!(r
            .add(d, "Broken", |dir| {
                fs::create_dir(dir)?;
                fs::write(dir.join("archive.json"), &invalid)?;
                Ok(())
            })
            .is_err());
        assert_eq!(
            fs::read(checked(d, "main")?.join("archive.json"))?,
            original
        );
        r.add(d, "Working", |p| initialize(d, p))?;
        assert_eq!(r.entries.len(), 2);
        Ok(())
    }
    #[test]
    fn renamed_trash_destination_and_legacy_names() -> Result<()> {
        let t = fixture()?;
        let d = t.path();
        launch(d, d)?;
        let mut r = Registry::read(d)?;
        let name = "Kurs 2026/27";
        r.add(d, name, |p| initialize(d, p))?;
        let id = r.entries[1].id.clone();
        let source = checked(d, &id)?;
        let bin = d.join("bin");
        fs::create_dir(&bin)?;
        let renamed = bin.join("Tafelraum-Kurs 2026-27 2");
        r.trash(d, &id, name, |stage| {
            assert!(stage
                .file_name()
                .unwrap()
                .to_string_lossy()
                .starts_with("Tafelraum-Kurs 2026-27 - "));
            move_exclusive(stage, &renamed)?;
            Ok(renamed.clone())
        })?;
        let mut r = Registry::read(d)?;
        let marker = &r.trashed[0];
        assert_eq!(
            marker.trash_name.as_deref(),
            Some("Tafelraum-Kurs 2026-27 2")
        );
        let mut fake = marker.clone();
        fake.trash_name = Some("../bin/Tafelraum-Kurs 2026-27 2".into());
        assert_eq!(fake.returned(&source), fake.staged(&source));
        fake.label = None;
        fake.trash_name = None;
        assert_eq!(
            fake.staged(&source),
            source.with_file_name(format!("Tafelraum-{}", fake.token))
        );
        // Simulate Finder putting the renamed folder back beside the original location.
        move_exclusive(
            &renamed,
            &source.with_file_name(renamed.file_name().unwrap()),
        )?;
        r.reconcile_trash(d)?;
        assert!(r.visible(&id));
        assert!(checked(d, &id).is_ok());
        Ok(())
    }
    #[test]
    fn trash_protects_active_and_recovers_interrupted_move() -> Result<()> {
        let t = fixture()?;
        let d = t.path();
        launch(d, d)?;
        let mut r = Registry::read(d)?;
        r.add(d, "Kurs", |p| initialize(d, p))?;
        let b = r.entries[1].id.clone();
        let a = r.entries[0].name.clone();
        let before = fs::read(checked(d, "main")?.join("archive.json"))?;
        for (id, name) in [("main", a.as_str()), ("../main", "Kurs"), (&b, "Wrong")] {
            assert!(r.trash(d, id, name, |_| unreachable!()).is_err());
        }
        let source = checked(d, &b)?;
        fs::write(source.join("demo"), b"synthetic")?;
        assert!(r.trash(d, &b, "Kurs", |_| Err(anyhow!("denied"))).is_err());
        assert!(r.visible(&b));
        let bin = d.join("temporary-bin");
        r.trash(d, &b, "Kurs", |path| {
            move_exclusive(path, &bin)?;
            Ok(bin.clone())
        })?;
        assert_eq!(r.clone().for_window().entries.len(), 1);
        assert!(r.trash(d, &b, "Kurs", |_| unreachable!()).is_err());
        assert!(backup_source(d, "main", &b).is_err());
        assert!(r.request(d, &b).is_err());
        r.add(d, "Kurs", |p| initialize(d, p))?;
        let staged = r.trashed[0].staged(&source);
        move_exclusive(&bin, &staged)?;
        fs::create_dir(&source)?;
        r.reconcile_trash(d)?;
        assert!(!r.visible(&b));
        assert_eq!(fs::read(staged.join("demo"))?, b"synthetic");
        assert!(fs::read_dir(&source)?.next().is_none());
        fs::remove_dir(&source)?;
        let mut r = Registry::read(d)?;
        r.reconcile_trash(d)?;
        assert_eq!(r.entries[1].name, "Kurs (2)");
        assert_eq!(fs::read(source.join("demo"))?, b"synthetic");
        assert_eq!(fs::read(checked(d, "main")?.join("archive.json"))?, before);
        r.request(d, &b)?;
        assert!(r.trash(d, &b, "Kurs (2)", |_| unreachable!()).is_err());
        assert_eq!(launch(d, d)?, b);
        ready(d, &b)?;
        let mut r = Registry::read(d)?;
        r.trash(d, "main", &a, |path| {
            move_exclusive(path, &bin)?;
            Ok(bin.clone())
        })?;
        assert_eq!(launch(d, d)?, b);
        assert!(d.join(INDEX).exists());
        move_exclusive(&bin, &r.trashed[0].staged(&root(d, "main")?))?;
        r.reconcile_trash(d)?;
        assert_eq!(fs::read(checked(d, "main")?.join("archive.json"))?, before);
        Ok(())
    }

    #[test]
    #[ignore = "Uses the system Trash only for a newly generated synthetic archive"]
    fn native_trash_and_put_back() -> Result<()> {
        let t = fixture()?;
        let d = t.path().canonicalize()?;
        launch(&d, &d)?;
        let mut r = Registry::read(&d)?;
        r.add(&d, "Test", |p| initialize(&d, p))?;
        let id = r.entries[1].id.clone();
        let source = checked(&d, &id)?;
        let bytes = fs::read(source.join("archive.json"))?;
        let dest = r.trash(&d, &id, "Test", mac_trash)?;
        assert!(!source.try_exists()?);
        let marker = &r.trashed[0];
        let staged = marker.staged(&source);
        ensure!(marker.matches(&dest), "test folder not accessible");
        let mut r = Registry::read(&d)?;
        // Only the test moves its own generated fixture back from the returned URL.
        let list = serde_json::to_value(r.clone().for_window())?;
        move_exclusive(&dest, &staged)?;
        assert_eq!(list.as_object().unwrap().len(), 2);
        assert_eq!(list["entries"].as_array().unwrap().len(), 1);
        assert!(!list.to_string().contains(&id));
        r.reconcile_trash(&d)?;
        assert!(r.visible(&id));
        assert_eq!(fs::read(checked(&d, &id)?.join("archive.json"))?, bytes);
        Ok(())
    }
    #[test]
    fn legacy_upgrade_switch_crash_and_next_update() -> Result<()> {
        let t = fixture()?;
        let d = t.path();
        let old = root(d, "main")?;
        // Optionally exercise a synthetic catalogue produced by a previous binary.
        if let Ok(doc) = std::env::var("TAFELRAUM_TEST_LEGACY_JSON") {
            fs::create_dir(&old)?;
            fs::write(old.join("archive.json"), doc)?;
        } else {
            initialize(d, &old)?;
        }
        let original = fs::read(old.join("archive.json"))?;
        fs::create_dir_all(old.join("_private/lesson-agent"))?;
        fs::write(old.join("_private/lesson-agent/A"), "A")?;
        assert_eq!(launch(d, d)?, "main");
        let mut r = Registry::read(d)?;
        r.add(d, "Semester 2", |p| initialize(d, p))?;
        assert!(r.add(d, " semester 2 ", |_| unreachable!()).is_err());
        let b = r.entries[1].id.clone();
        let new = checked(d, &b)?;
        assert_eq!(
            backup_source(d, "main", &b)?,
            (new.clone(), "Semester 2".into())
        );
        assert!(backup_source(d, "main", "../main").is_err());
        assert!(backup_source(d, &b, "main").is_err());
        assert!(backup_source(d, RECOVERY, "main").is_err());
        assert!(!new.join("_private").exists());
        r.add(d, "Semester 3", |p| initialize(d, p))?;
        let third = checked(d, &r.entries[2].id)?;
        assert_ne!(third.parent(), new.parent());
        assert_ne!(old.parent(), new.parent());
        assert!(r.request(d, "../unterrichtsarchiv").is_err());
        r.request(d, &b)?;
        assert!(backup_source(d, "main", &b).is_err());
        assert_eq!(launch(d, d)?, b);
        // Kill before READY. The previous confirmed archive must win.
        assert_eq!(launch(d, d)?, "main");
        Registry::read(d)?.request(d, &b)?;
        assert_eq!(launch(d, d)?, b);
        ready(d, &b)?;
        fs::write(d.join(INDEX), "{")?;
        assert_eq!(launch(d, d)?, b);
        Registry::read(d)?.request(d, "main")?;
        assert_eq!(launch(d, d)?, "main");
        ready(d, "main")?;
        assert_eq!(fs::read(old.join("archive.json"))?, original);
        assert_eq!(fs::read(old.join("_private/lesson-agent/A"))?, b"A");
        fs::remove_dir_all(&new)?;
        assert!(Registry::read(d)?.request(d, &b).is_err());
        symlink(&old, &new)?;
        assert!(Registry::read(d)?.request(d, &b).is_err());
        fs::remove_file(old.join("archive.json"))?;
        assert_eq!(launch(d, d)?, RECOVERY);
        let id = r.entries[2].id.clone();
        Registry::read(d)?.request(d, &id)?;
        assert_eq!(launch(d, d)?, id);
        ready(d, &id)?;
        assert!(!old.join("archive.json").exists());
        Ok(())
    }
    #[test]
    fn preserve_unknown_registry_and_damaged_original() -> Result<()> {
        let t = fixture()?;
        let d = t.path();
        launch(d, d)?;
        let p = d.join(INDEX);
        fs::write(&p, br#"{"version":2,"newShape":[]}"#)?;
        assert!(launch(d, d).is_err());
        assert_eq!(fs::read(&p)?, br#"{"version":2,"newShape":[]}"#);
        fs::write(&p, "{")?;
        assert_eq!(launch(d, d)?, "main");
        let saved = fs::read_dir(d)?
            .flatten()
            .find(|f| {
                f.file_name()
                    .to_string_lossy()
                    .starts_with("archives.damaged-")
            })
            .unwrap();
        assert_eq!(fs::read(saved.path())?, b"{");
        let file = root(d, "main")?.join("archive.json");
        let mut doc: serde_json::Value = serde_json::from_slice(&fs::read(&file)?)?;
        doc["catalog"]
            .as_object_mut()
            .unwrap()
            .remove("hiddenLessonIds");
        fs::write(&file, serde_json::to_vec(&doc)?)?;
        assert_eq!(launch(d, d)?, RECOVERY);
        restore(d, RECOVERY, "New", |p| initialize(d, p))?;
        let mut r = Registry::read(d)?;
        let new = r.entries[1].id.clone();
        r.request(d, &new)?;
        assert_eq!(launch(d, d)?, new);
        assert_eq!(Registry::read(d)?.active, "main");
        ready(d, &new)?;
        assert_eq!(launch(d, d)?, new);
        Ok(())
    }
    #[test]
    fn recover_only_published_additions() -> Result<()> {
        let t = fixture()?;
        let d = t.path();
        assert_eq!(launch(d, d)?, "main");
        let mut r = Registry::read(d)?;
        assert!(r
            .add(d, "Incomplete", |_| Err(anyhow!("disk full")))
            .is_err());
        assert_eq!(Registry::read(d)?.entries.len(), 1);
        let id = "c".repeat(64);
        r.adding = Some(Entry {
            id: id.clone(),
            name: "Recovered".into(),
        });
        r.save(d)?;
        fs::create_dir(d.join("archives").join(&id))?;
        initialize(d, &root(d, &id)?)?;
        for _ in 0..3 {
            assert_eq!(launch(d, d)?, "main");
            assert_eq!(Registry::read(d)?.entries.len(), 2);
        }
        for f in [INDEX, MIRROR] {
            fs::write(d.join(f), "broken")?
        }
        assert!(launch(d, d).is_err());
        assert!(checked(d, &id).is_ok());
        Ok(())
    }
}
