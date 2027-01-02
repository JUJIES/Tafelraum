pub use age::secrecy::SecretString;
pub trait Runtime {
    fn workspace(&self) -> &Path;
    fn check(&self, dir: &Path) -> Result<()>;
    fn space(&self, dir: &Path, bytes: u64) -> Result<()>;
    fn checkpoint(&self, phase: &str) -> Result<()>;
    fn fault(&self, _point: &str) -> Result<()> {
        Ok(())
    }
    fn progress(&self, _done: u64, _total: u64) {}
}
pub fn unsupported(e: &anyhow::Error) -> bool {
    e.downcast_ref::<io::Error>().is_some_and(|err| {
        err.raw_os_error() == Some(rustix::io::Errno::NOTSUP.raw_os_error())
            || matches!(
                err.kind(),
                io::ErrorKind::Unsupported | io::ErrorKind::CrossesDevices
            )
    })
}

use age::{Decryptor, Encryptor, scrypt};
use anyhow::{Result, bail, ensure};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    collections::HashSet,
    fs::{self, File},
    io::{self, BufReader, BufWriter, Read, Seek, SeekFrom, Write},
    os::unix::fs::{DirBuilderExt, MetadataExt, OpenOptionsExt},
    path::Path,
    time::SystemTime,
};
use unicode_normalization::UnicodeNormalization;
use zip::{CompressionMethod, ZipArchive, ZipWriter, write::SimpleFileOptions};

const MAX_FILES: usize = 150_000;
const MAX_TOTAL: u64 = 128 << 30;
const MAX_MANIFEST: u64 = 48 << 20;
const FORMAT: &str = "tafelraum-backup";
const WORK: u8 = 17;

#[derive(Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Inventory {
    format: String,
    version: u32,
    directories: Vec<String>,
    files: Vec<Entry>,
}
#[derive(Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Entry {
    path: String,
    bytes: u64,
    sha256: String,
}

#[derive(PartialEq)]
pub struct Source {
    name: String,
    directory: bool,
    size: u64,
    inode: u64,
    modified: SystemTime,
    changed: (i64, i64),
}

fn safe(name: &str) -> Result<()> {
    ensure!(
        !name.is_empty() && name.len() <= 1024 && name.split('/').count() <= 40,
        "path limit"
    );
    for part in name.split('/') {
        // A Mac backup preserves material names, including history. Never interpret
        // a component as a drive, separator or traversal, even on another host.
        ensure!(
            !part.is_empty()
                && part.len() <= 255
                && !matches!(part, "." | "..")
                && !part.chars().any(|c| c.is_control() || r"\:".contains(c)),
            "unsafe archive path"
        );
        #[cfg(not(target_os = "macos"))]
        {
            let stem = part.split('.').next().unwrap().trim().to_ascii_uppercase();
            ensure!(
                !part.ends_with(['.', ' '])
                    && !part.chars().any(|c| r#"*?"<>|"#.contains(c))
                    && !matches!(stem.as_str(), "CON" | "PRN" | "AUX" | "NUL")
                    && !(stem.len() == 4
                        && (stem.starts_with("COM") || stem.starts_with("LPT"))
                        && stem.as_bytes()[3].is_ascii_digit()),
                "unsafe archive path"
            );
        }
    }
    Ok(())
}

// Only explicitly reviewed private stores belong to an archive backup.
fn include(name: &str) -> Result<bool> {
    if name.rsplit('/').next() == Some(".DS_Store") {
        return Ok(false);
    }
    let mut parts = name.split('/');
    match parts.next().unwrap() {
        "_private" => match parts.next() {
            None | Some("student-notes") => (),
            Some("lesson-agent") => match parts.next() {
                None | Some("conversations" | "material-results") => (),
                Some(key) if key.len() == 64 && key.bytes().all(|b| b.is_ascii_hexdigit()) => (),
                Some("native-threads") => return Ok(false),
                _ => bail!("unknown private chat store"),
            },
            _ => bail!("unknown private store"),
        },
        ".material-removals.json" => ensure!(parts.next().is_none(), "unexpected removal log"),
        ".history" => ensure!(
            matches!(parts.next(), None | Some("worksheet-styles")),
            "unknown history"
        ),
        "archive.json" | "faecher" | "_history" | "_unassigned" | "klassen" => (),
        _ => bail!("unclassified archive content"),
    }
    Ok(true)
}

pub fn scan(root: &Path) -> Result<Vec<Source>> {
    fn walk(
        root: &Path,
        dir: &Path,
        list: &mut Vec<Source>,
        seen: &mut HashSet<String>,
    ) -> Result<()> {
        for entry in fs::read_dir(dir)? {
            let path = entry?.path();
            let name = path
                .strip_prefix(root)?
                .to_str()
                .ok_or_else(|| anyhow::anyhow!("non-UTF8"))?
                .to_owned();
            safe(&name)?;
            let m = path.symlink_metadata()?;
            ensure!(
                m.is_dir() || (m.is_file() && m.nlink() == 1),
                "links or special files"
            );
            if !include(&name)? {
                continue;
            }
            ensure!(
                seen.len() < MAX_FILES
                    && seen.insert(name.nfc().collect::<String>().to_lowercase()),
                "duplicate or excessive paths"
            );
            if m.is_dir() {
                walk(root, &path, list, seen)?
            }
            list.push(Source {
                name,
                directory: m.is_dir(),
                size: if m.is_dir() { 0 } else { m.len() },
                inode: m.ino(),
                modified: m.modified()?,
                changed: (m.ctime(), m.ctime_nsec()),
            });
        }
        Ok(())
    }
    ensure!(
        root.symlink_metadata()?.is_dir(),
        "archive directory required"
    );
    let mut list = Vec::new();
    walk(root, root, &mut list, &mut HashSet::new())?;
    list.sort_unstable_by(|a, b| a.name.cmp(&b.name));
    Ok(list)
}

// fclonefileat never silently falls back to copying the file contents.
// Keep the writer guard for this entire operation, including the second scan.
#[cfg(target_os = "macos")]
pub fn snapshot(rt: &dyn Runtime, root: &Path, sources: &[Source]) -> Result<tempfile::TempDir> {
    use rustix::fs::{CloneFlags, Mode, OFlags, fclonefileat, open};
    let tmp = tempfile::Builder::new()
        .prefix("snapshot-")
        .permissions(<fs::Permissions as std::os::unix::fs::PermissionsExt>::from_mode(0o700))
        .tempdir_in(rt.workspace())?;
    let target = File::open(tmp.path())?;
    for (i, s) in sources.iter().enumerate() {
        if i % 64 == 0 {
            rt.checkpoint("files")?;
        }
        if s.directory {
            fs::DirBuilder::new()
                .mode(0o700)
                .create(tmp.path().join(&s.name))?;
        } else {
            let input = File::from(open(
                root.join(&s.name),
                OFlags::RDONLY | OFlags::NOFOLLOW | OFlags::CLOEXEC | OFlags::NONBLOCK,
                Mode::empty(),
            )?);
            let meta = input.metadata()?;
            ensure!(
                meta.is_file() && meta.ino() == s.inode && meta.nlink() == 1,
                "source replaced"
            );
            rt.fault("unsupported")?;
            fclonefileat(&input, &target, s.name.as_str(), CloneFlags::NOOWNERCOPY)
                .map_err(io::Error::from)?;
        }
    }
    rt.checkpoint("cloned")?;
    ensure!(sources == scan(root)?, "source changed during clone");
    Ok(tmp)
}

#[cfg(not(target_os = "macos"))]
pub fn snapshot(_: &dyn Runtime, _: &Path, _: &[Source]) -> Result<tempfile::TempDir> {
    bail!("APFS experiment requires macOS");
}

fn bounded_total(sizes: impl Iterator<Item = u64>) -> Result<u64> {
    let mut total = 0;
    for n in sizes {
        ensure!(n <= MAX_TOTAL - total, "archive size limit");
        total += n;
    }
    Ok(total)
}

struct Progress {
    buffer: Vec<u8>,
    total: u64,
    done: u64,
    next: u64,
    writing: bool,
}
impl Progress {
    fn new(total: u64, writing: bool) -> Self {
        Self {
            buffer: vec![0; 256 * 1024],
            total,
            done: 0,
            next: 0,
            writing,
        }
    }
    fn transfer(
        &mut self,
        rt: &dyn Runtime,
        mut input: impl Read,
        mut out: impl Write,
        size: u64,
    ) -> Result<String> {
        let mut hash = Sha256::new();
        let mut left = size;
        loop {
            let n = input.read(&mut self.buffer)?;
            if n == 0 {
                break;
            }
            ensure!(n as u64 <= left, "entry exceeds declaration");
            left -= n as u64;
            let block = &self.buffer[..n];
            hash.update(block);
            out.write_all(block)?;
            self.done += n as u64;
            if self.done >= self.next {
                rt.progress(self.done, self.total);
                self.next = self.done + (16 << 20);
                // Pure verification streams into a sink and needs no disk reserve.
                if self.writing {
                    rt.checkpoint("stream")?;
                }
            }
        }
        ensure!(left == 0, "short entry");
        Ok(format!("{:x}", hash.finalize()))
    }
}

fn stored(name: &str) -> bool {
    let ext = name.rsplit('.').next().unwrap().to_ascii_lowercase();
    matches!(
        ext.as_str(),
        "jpg"
            | "jpeg"
            | "png"
            | "mp4"
            | "pdf"
            | "mp3"
            | "webp"
            | "zip"
            | "docx"
            | "pptx"
            | "m4a"
            | "webm"
            | "ogg"
    )
}

pub fn preflight(rt: &dyn Runtime, root: &Path, sources: &[Source]) -> Result<bool> {
    let total = bounded_total(sources.iter().map(|s| s.size))?;
    let mut estimate = 128;
    let mut minimum = 0;
    for s in sources {
        estimate += s.name.len() as u64 + if s.directory { 4 } else { 128 };
        minimum += 2 * s.name.len() as u64 + 256;
        if stored(&s.name) {
            minimum += s.size;
        }
    }
    ensure!(estimate <= MAX_MANIFEST, "manifest too large");
    rt.space(root, minimum + minimum / 3000)?;
    // Cloning scales with path count. Avoid thousands of metadata operations
    // when the streaming cost of the payload is smaller.
    Ok(
        cfg!(target_os = "macos")
            && (sources.len() <= 512 || total >= sources.len() as u64 * 32768),
    )
}

pub fn pack(
    rt: &dyn Runtime,
    root: &Path,
    sources: &[Source],
    file: &File,
    password: &SecretString,
) -> Result<Inventory> {
    let total = bounded_total(sources.iter().map(|s| s.size))?;
    rt.check(root)?;
    let mut progress = Progress::new(total, true);
    let mut recipient = scrypt::Recipient::new(password.clone());
    recipient.set_work_factor(WORK);
    let enc = Encryptor::with_recipients(std::iter::once(&recipient as &dyn age::Recipient))?;
    let mut zip = ZipWriter::new_stream(enc.wrap_output(BufWriter::new(file))?);
    let mut inventory = Inventory {
        format: FORMAT.into(),
        version: 1,
        directories: vec![],
        files: vec![],
    };
    rt.checkpoint("packing")?;
    for (i, s) in sources.iter().enumerate() {
        if i % 64 == 0 {
            rt.checkpoint("files")?
        }
        if s.directory {
            inventory.directories.push(s.name.clone());
            continue;
        }
        let input = File::options()
            .read(true)
            .custom_flags(
                (rustix::fs::OFlags::NOFOLLOW | rustix::fs::OFlags::NONBLOCK).bits() as i32,
            )
            .open(root.join(&s.name))?;
        ensure!(input.metadata()?.ino() == s.inode, "source replaced");
        let options = SimpleFileOptions::default().large_file(s.size >= 0xff00_0000);
        let options = if stored(&s.name) {
            options.compression_method(CompressionMethod::Stored)
        } else {
            options
                .compression_method(CompressionMethod::Deflated)
                .compression_level(Some(3))
        };
        zip.start_file(format!("archive/{}", s.name), options)?;
        let sha256 = progress.transfer(rt, input, &mut zip, s.size)?;
        inventory.files.push(Entry {
            path: s.name.clone(),
            bytes: s.size,
            sha256,
        });
    }
    zip.start_file(
        "manifest.json",
        SimpleFileOptions::default().compression_method(CompressionMethod::Deflated),
    )?;
    serde_json::to_writer(&mut zip, &inventory)?;
    zip.finish()?.into_inner().finish()?.flush()?;
    rt.fault("file-sync")?;
    file.sync_all()?;
    rt.space(root, 0)?;
    ensure!(sources == scan(root)?, "source changed during backup");
    Ok(inventory)
}

// Only our own single-disk, comment-free ZIP dialect. Bound the central
// directory before handing the stream to the ZIP index allocator.
fn check_index(stream: &mut (impl Read + Seek)) -> Result<()> {
    let mut end = [0; 22];
    let pos = stream.seek(SeekFrom::End(-22))?;
    stream.read_exact(&mut end)?;
    ensure!(
        &end[..4] == b"PK\x05\x06" && end[20..] == [0, 0],
        "invalid ZIP footer"
    );
    let mut count = u16::from_le_bytes(end[10..12].try_into()?) as u64;
    let mut size = u32::from_le_bytes(end[12..16].try_into()?) as u64;
    let mut offset = u32::from_le_bytes(end[16..20].try_into()?) as u64;
    let mut limit = pos;
    if pos >= 76 {
        stream.seek(SeekFrom::End(-98))?;
        let mut tail = [0; 76];
        stream.read_exact(&mut tail)?;
        if &tail[56..60] == b"PK\x06\x07" {
            limit -= 76;
            ensure!(
                &tail[..4] == b"PK\x06\x06"
                    && u64::from_le_bytes(tail[64..72].try_into()?) == limit,
                "invalid ZIP64 footer"
            );
            count = u64::from_le_bytes(tail[32..40].try_into()?);
            size = u64::from_le_bytes(tail[40..48].try_into()?);
            offset = u64::from_le_bytes(tail[48..56].try_into()?);
        }
    }
    ensure!(
        count <= MAX_FILES as u64 + 1
            && size <= MAX_MANIFEST * 2
            && offset.checked_add(size) == Some(limit),
        "ZIP index limit"
    );
    stream.rewind()?;
    Ok(())
}

pub fn read(
    rt: &dyn Runtime,
    file: File,
    password: &SecretString,
    stage: Option<&Path>,
) -> Result<Inventory> {
    let mut identity = scrypt::Identity::new(password.clone());
    identity.set_max_work_factor(WORK);
    let dec = Decryptor::new_buffered(BufReader::new(file))?;
    ensure!(dec.is_scrypt(), "password required");
    let mut stream = dec.decrypt(std::iter::once(&identity as &dyn age::Identity))?;
    // age already caches a decrypted chunk. A second BufReader reads ahead
    // and discards that cache on every ZIP entry seek.
    check_index(&mut stream)?;
    let mut zip = ZipArchive::new(stream)?;
    ensure!(zip.len() <= MAX_FILES + 1, "bad ZIP inventory");
    let mut bytes = Vec::new();
    let manifest = zip.by_name("manifest.json")?;
    let manifest_start = manifest.header_start();
    manifest.take(MAX_MANIFEST + 1).read_to_end(&mut bytes)?;
    ensure!(bytes.len() as u64 <= MAX_MANIFEST, "manifest too large");
    let inventory: Inventory = serde_json::from_slice(&bytes)?;
    ensure!(
        inventory.version == 1
            && matches!(inventory.format.as_str(), FORMAT | "tafelraum-backup-lab")
            && inventory.files.len() + 1 == zip.len()
            && inventory.files.iter().any(|e| e.path == "archive.json"),
        "invalid manifest"
    );
    let total = bounded_total(inventory.files.iter().map(|e| e.bytes))?;
    if let Some(dir) = stage {
        rt.space(dir, total)?
    }
    drop(bytes);
    let mut progress = Progress::new(total, stage.is_some());
    let mut seen = HashSet::new();
    ensure!(
        inventory.directories.len() + inventory.files.len() <= MAX_FILES,
        "path limit"
    );
    for name in &inventory.directories {
        safe(name)?;
        ensure!(
            include(name)? && seen.insert(name.nfc().collect::<String>().to_lowercase()),
            "duplicate directory"
        );
        if let Some(dir) = stage {
            fs::DirBuilder::new()
                .recursive(true)
                .mode(0o700)
                .create(dir.join(name))?;
        }
    }
    // Entries are in physical order, so overlap checks are linear.
    let mut end = 0;
    for (i, e) in inventory.files.iter().enumerate() {
        if i % 64 == 0 {
            rt.checkpoint("files")?
        }
        safe(&e.path)?;
        ensure!(
            include(&e.path)? && seen.insert(e.path.nfc().collect::<String>().to_lowercase()),
            "excluded or duplicate path"
        );
        let entry = zip.by_index(i)?;
        ensure!(entry.header_start() >= end, "overlap");
        end = entry
            .data_start()
            .and_then(|v| v.checked_add(entry.compressed_size()))
            .ok_or_else(|| anyhow::anyhow!("invalid offset"))?;
        ensure!(end <= manifest_start, "invalid range");
        ensure!(
            entry.name_raw() == format!("archive/{}", e.path).as_bytes()
                && entry.is_file()
                && !entry.is_symlink()
                && entry.size() == e.bytes,
            "unexpected ZIP entry"
        );
        let hash = if let Some(dir) = stage {
            let path = dir.join(&e.path);
            fs::DirBuilder::new()
                .recursive(true)
                .mode(0o700)
                .create(path.parent().unwrap())?;
            let mut out = File::options()
                .create_new(true)
                .write(true)
                .mode(0o600)
                .open(path)?;
            let result = progress.transfer(rt, entry, &mut out, e.bytes)?;
            // Request a file sync per entry. Reserve the macOS full hardware
            // flush for the completed tree and journal transitions.
            rt.fault("extract-sync")?;
            rustix::fs::fsync(&out)?;
            result
        } else {
            progress.transfer(rt, entry, io::sink(), e.bytes)?
        };
        ensure!(hash == e.sha256, "checksum mismatch");
    }
    if let Some(dir) = stage {
        for name in inventory.directories.iter().rev() {
            rustix::fs::fsync(File::open(dir.join(name))?)?;
        }
        File::open(dir)?.sync_all()?;
    }
    Ok(inventory)
}

#[cfg(test)]
mod tests {
    struct TestRuntime;
    impl Runtime for TestRuntime {
        fn workspace(&self) -> &Path {
            unreachable!()
        }
        fn check(&self, _: &Path) -> Result<()> {
            unreachable!()
        }
        fn space(&self, _: &Path, _: u64) -> Result<()> {
            unreachable!()
        }
        fn checkpoint(&self, phase: &str) -> Result<()> {
            ensure!(phase != "stream", "space");
            Ok(())
        }
    }

    use super::*;
    #[test]
    fn full_disk_blocks_writes_but_not_read_only_verification() {
        let transfer =
            |writing| Progress::new(4, writing).transfer(&TestRuntime, &b"data"[..], io::sink(), 4);
        assert!(transfer(false).is_ok());
        assert_eq!(transfer(true).unwrap_err().to_string(), "space");
    }
    #[test]
    fn reject_oversized_index_before_zip_open() {
        let mut footer = [0; 22];
        footer[..4].copy_from_slice(b"PK\x05\x06");
        footer[12..16].copy_from_slice(&u32::MAX.to_le_bytes());
        assert!(check_index(&mut io::Cursor::new(footer)).is_err());
    }
    #[test]
    fn paths_and_limits() {
        for name in [
            "/absolute",
            "../outside",
            "a/../b",
            "c:\\data",
            "a/./b",
            "a/..",
            "C:/data",
            "a/..\\b",
            "a/\0",
            "a//b",
            ".",
            "",
        ] {
            assert!(safe(name).is_err());
        }
        for name in [
            "a/NUL.txt",
            "a/COM1",
            "a/b.",
            "a/Wer bin ich?.pdf",
            "a/A*B|C<>.png",
        ] {
            assert_eq!(safe(name).is_ok(), cfg!(target_os = "macos"));
        }
        assert!(safe("faecher/übung/.history/original.json").is_ok());
        assert!(bounded_total([MAX_TOTAL, 1].into_iter()).is_err());
        assert!(bounded_total([1, u64::MAX].into_iter()).is_err());
    }
    #[test]
    fn reject_decompressed_bytes_past_entry_size() {
        let mut output = Vec::new();
        assert!(
            Progress::new(1, true)
                .transfer(&TestRuntime, &b"longer"[..], &mut output, 1)
                .is_err()
        );
        assert!(output.is_empty());
    }
}
