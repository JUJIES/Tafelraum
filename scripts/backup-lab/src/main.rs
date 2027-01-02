// Laboratory only. No desktop entry point and no implicit archive location.
use archive_container as container;
struct Lab;
impl container::Runtime for Lab {
    fn workspace(&self) -> &Path {
        Path::new(WORKSPACE)
    }
    fn check(&self, dir: &Path) -> Result<()> {
        check(dir)
    }
    fn space(&self, dir: &Path, bytes: u64) -> Result<()> {
        space(dir, bytes)
    }
    fn checkpoint(&self, phase: &str) -> Result<()> {
        checkpoint(phase)
    }
    fn progress(&self, n: u64, total: u64) {
        println!("bytes {n} {total}")
    }
    fn fault(&self, point: &str) -> Result<()> {
        if point == "unsupported" && fault(point).is_err() {
            return Err(io::Error::from(rustix::io::Errno::NOTSUP).into());
        }
        fault(point)
    }
}
use age::secrecy::ExposeSecret;
use age::secrecy::SecretString;
use anyhow::{Context, Result, bail, ensure};
use std::{
    env,
    fs::{self, File},
    io::{self, Write},
    os::unix::fs::{DirBuilderExt, MetadataExt},
    path::Path,
    process::Command,
    time::Instant,
};
use tempfile::NamedTempFile;

const LIVE: &str = "unterrichtsarchiv";
const WORKSPACE: &str = ".lab-work";
const STAGE: &str = ".lab-work/incoming";
const OLD: &str = "previous";
const BACKUP: &str = "test.tafelraum-backup";
const JOURNAL: &str = "restoring";
const RESERVE: u64 = 1 << 30;

fn fault(point: &str) -> Result<()> {
    ensure!(
        env::var("LAB_FAULT").as_deref() != Ok(point),
        "simulated I/O failure: {point}"
    );
    Ok(())
}
fn checkpoint(phase: &str) -> Result<()> {
    if phase != "stream" && phase != "files" {
        println!("phase {phase}");
    }
    if env::var("LAB_PAUSE").as_deref() == Ok(phase) {
        println!("paused {phase}");
        while !Path::new("resume").exists() && !Path::new("cancel").exists() {
            std::thread::sleep(std::time::Duration::from_millis(5));
        }
    }
    if phase != "committed" && !Path::new(JOURNAL).exists() {
        ensure!(!Path::new("cancel").exists(), "cancelled");
    }
    if phase == "stream" {
        space(Path::new("."), 0)?;
    }
    Ok(())
}

fn space(dir: &Path, bytes: u64) -> Result<()> {
    let available = fs2::available_space(dir)?;
    let cap = env::var("LAB_QUOTA").map_or(Ok(u64::MAX), |v| v.parse())?;
    ensure!(
        available.min(cap) >= bytes + RESERVE,
        "insufficient free space"
    );
    Ok(())
}
fn sync_dir() -> Result<()> {
    File::open(WORKSPACE)?.sync_all()?;
    File::open(".")?.sync_all()?;
    Ok(())
}
fn mark(name: &str, value: &[u8]) -> Result<()> {
    let mut tmp = NamedTempFile::new_in(WORKSPACE)?;
    tmp.write_all(value)?;
    tmp.as_file().sync_all()?;
    tmp.persist(name)?;
    sync_dir()
}
fn lock(name: &str) -> Result<File> {
    let f = File::options()
        .create(true)
        .truncate(false)
        .write(true)
        .open(name)?;
    ensure!(f.try_lock().is_ok(), "busy");
    Ok(f)
}
fn valid(dir: impl AsRef<Path>) -> Result<bool> {
    let script = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../prototypes/surface-shell-a-b/archive-backup-check.mjs");
    let status = Command::new(env::var("LAB_NODE")?)
        .arg("--max-old-space-size=512")
        .arg(script)
        .arg(dir.as_ref())
        .stderr(std::process::Stdio::null())
        .status()?;
    match status.code() {
        Some(0) => Ok(true),
        Some(42 | 43) => Ok(false),
        _ => bail!("archive validation failed: validator unavailable"),
    }
}
fn check(dir: impl AsRef<Path>) -> Result<()> {
    ensure!(valid(dir)?, "archive validation failed");
    Ok(())
}

fn backup(
    password: &SecretString,
    destination: &str,
    mut release: Option<(File, Instant)>,
    mode: &str,
    sources: &[container::Source],
) -> Result<()> {
    ensure!(!Path::new(destination).try_exists()?, "destination exists");
    let start = Instant::now();
    checkpoint("prepare")?;
    let recommended = container::preflight(&Lab, Path::new(LIVE), sources)?;
    let out = tempfile::Builder::new()
        .prefix("writing-")
        .tempfile_in(WORKSPACE)?;
    let mut resume = || {
        if let Some((writes, since)) = release.take() {
            drop(writes);
            println!("released_us {}", since.elapsed().as_micros());
        }
    };
    let snapshot = if mode == "backup-clone" || (mode == "backup-auto" && recommended) {
        match container::snapshot(&Lab, Path::new(LIVE), sources) {
            Ok(tmp) => {
                resume();
                checkpoint("detached")?;
                Some(tmp)
            }
            Err(e) if mode == "backup-auto" && container::unsupported(&e) => {
                println!("fallback unsupported");
                None
            }
            Err(e) => return Err(e),
        }
    } else {
        None
    };
    let inventory = if let Some(tmp) = &snapshot {
        println!("strategy clone");
        container::pack(
            &Lab,
            tmp.path(),
            &container::scan(tmp.path())?,
            out.as_file(),
            password,
        )?
    } else {
        println!("strategy direct");
        container::pack(&Lab, Path::new(LIVE), sources, out.as_file(), password)?
    };
    resume();
    if let Some(tmp) = snapshot {
        tmp.close()?;
    }
    println!(
        "packed {} {}",
        start.elapsed().as_millis(),
        out.as_file().metadata()?.len()
    );
    checkpoint("verify")?;
    ensure!(
        inventory == container::read(&Lab, out.reopen()?, password, None)?,
        "changed inventory"
    );
    checkpoint("publish")?;
    fault("publish-write")?;
    out.persist_noclobber(destination)?;
    fault("publish-sync")
        .and_then(|_| sync_dir())
        .context("published and verified, durability uncertain")?;
    println!("verified {}", start.elapsed().as_millis());
    Ok(())
}

// The marker stays outside the replaceable tree. Any uncommitted swap rolls
// back, including a second interruption during rollback itself.
#[derive(serde::Serialize, serde::Deserialize)]
struct Journal {
    generation: String,
    original: Option<u64>,
    incoming: u64,
}

fn clean() -> Result<()> {
    ensure!(
        fs::read(".lab-work/owner")? == b"lab-v1",
        "foreign workspace"
    );
    for entry in fs::read_dir(WORKSPACE)? {
        let e = entry?;
        if e.file_name() == "owner" {
            continue;
        }
        if e.file_type()?.is_dir() {
            fs::remove_dir_all(e.path())?
        } else {
            fs::remove_file(e.path())?
        }
    }
    Ok(())
}
fn identity(path: &str) -> Result<Option<u64>> {
    match fs::symlink_metadata(path) {
        Ok(meta) => {
            ensure!(meta.is_dir(), "unexpected archive root");
            Ok(Some(meta.ino()))
        }
        Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(e.into()),
    }
}
fn recover() -> Result<()> {
    if Path::new(JOURNAL).try_exists()? {
        let state: Journal = serde_json::from_slice(&fs::read(JOURNAL)?)?;
        let moved = identity(OLD)?;
        ensure!(
            moved.is_none() || moved == state.original,
            "unexpected rollback tree"
        );
        if moved.is_some() || state.original.is_none() {
            if Path::new(LIVE).try_exists()? {
                ensure!(
                    identity(LIVE)? == Some(state.incoming) && !Path::new(STAGE).try_exists()?,
                    "ambiguous rollback"
                );
                fs::rename(LIVE, STAGE)?;
                sync_dir()?;
                checkpoint("rolling-back")?;
            }
            if state.original.is_some() {
                fs::rename(OLD, LIVE)?;
                sync_dir()?;
            }
        }
        ensure!(identity(LIVE)? == state.original, "missing rollback source");
        mark("generation", state.generation.as_bytes())?;
        fs::remove_file(JOURNAL)?;
        sync_dir()?;
    }
    clean()
}

fn restore(password: &SecretString, rescue: &SecretString) -> Result<()> {
    ensure!(
        password.expose_secret() != rescue.expose_secret(),
        "independent rescue password required"
    );
    checkpoint("extract")?;
    fs::DirBuilder::new().mode(0o700).create(STAGE)?;
    container::read(&Lab, File::open(BACKUP)?, password, Some(Path::new(STAGE)))?;
    let incoming = container::scan(Path::new(STAGE))?;
    check(STAGE)?;
    let live = Path::new(LIVE);
    let original_id = identity(LIVE)?;
    let had_live = original_id.is_some();
    let original = had_live.then(|| container::scan(live)).transpose()?;
    checkpoint("safety")?;
    let id = tempfile::Builder::new()
        .prefix("safety-")
        .rand_bytes(16)
        .tempfile_in(WORKSPACE)?;
    let generation = id
        .path()
        .file_name()
        .unwrap()
        .to_string_lossy()
        .into_owned();
    if let Some(files) = &original {
        if valid(live)? {
            backup(
                rescue,
                &format!("{generation}.tafelraum-backup"),
                None,
                "backup",
                files,
            )?;
        } else {
            // A damaged tree must never be labelled a verified backup.
            println!("damaged archive retained locally");
        }
    }
    checkpoint("ready")?;
    ensure!(
        original_id == identity(LIVE)?
            && original == had_live.then(|| container::scan(live)).transpose()?
            && incoming == container::scan(Path::new(STAGE))?,
        "archive changed before swap"
    );
    let state = Journal {
        generation: fs::read_to_string("generation")?,
        original: original_id,
        incoming: fs::metadata(STAGE)?.ino(),
    };
    if Path::new(OLD).try_exists()? {
        let retained = format!("retained-{generation}");
        ensure!(!Path::new(&retained).try_exists()?, "retention collision");
        fs::rename(OLD, retained)?;
        sync_dir()?;
    }
    mark(JOURNAL, &serde_json::to_vec(&state)?)?;
    checkpoint("journal")?;
    if had_live {
        fs::rename(LIVE, OLD)?;
        sync_dir()?;
    }
    checkpoint("old-moved")?;
    fs::rename(STAGE, LIVE)?;
    fault("swap-sync")?;
    sync_dir()?;
    checkpoint("new-live")?;
    check(LIVE)?;
    ensure!(incoming == container::scan(live)?, "activation changed");
    mark("generation", generation.as_bytes())?;
    checkpoint("generation")?;
    fs::remove_file(JOURNAL)?;
    fault("commit-sync")
        .and_then(|_| sync_dir())
        .context("activated, durability uncertain")?;
    checkpoint("committed")?;
    Ok(())
}

fn password_line() -> Result<SecretString> {
    let mut secret = String::new();
    io::stdin().read_line(&mut secret)?;
    secret.truncate(secret.trim_end_matches(['\n', '\r']).len());
    ensure!(secret.len() >= 12, "password required");
    Ok(secret.into())
}

fn main() -> Result<()> {
    let mut args = env::args().skip(1);
    let operation = args.next().unwrap_or_default();
    let root = fs::canonicalize(args.next().unwrap_or_default())?;
    ensure!(
        root.parent() == Some(fs::canonicalize(env::temp_dir())?.as_path())
            && root
                .file_name()
                .unwrap()
                .to_string_lossy()
                .starts_with("tafelraum-backup-lab-")
            && fs::read(root.join("synthetic"))? == b"lab-v1",
        "synthetic sandbox required"
    );
    env::set_current_dir(&root)?;
    for item in fs::read_dir(".")? {
        ensure!(!item?.file_type()?.is_symlink(), "unexpected link");
    }
    ensure!(
        fs::read(".lab-work/owner")? == b"lab-v1",
        "foreign workspace"
    );
    if operation == "writer" || operation == "host" {
        let _guard = lock("writes.lock")?;
        ensure!(
            !Path::new(JOURNAL).exists()
                && fs::read_to_string("generation")? == args.next().unwrap_or_default(),
            "stale session"
        );
        if operation == "host" {
            use std::os::unix::process::CommandExt;
            ensure!(
                Path::new(LIVE).join("archive.json").is_file(),
                "recover before startup"
            );
            check(LIVE)?;
            // Carry the OS lock across exec, so it lives exactly as long as
            // the actual persistence worker, even if its parent is killed.
            rustix::io::fcntl_setfd(&_guard, rustix::io::FdFlags::empty())?;
            return Err(Command::new(env::var("LAB_NODE")?)
                .arg(Path::new(env!("CARGO_MANIFEST_DIR")).join("host.mjs"))
                .arg(&root)
                .exec()
                .into());
        }
        println!("writer-ready");
        io::stdin().read_line(&mut String::new())?;
        return Ok(());
    }
    let _operation = lock("operation.lock")?;
    if operation == "recover" {
        let _writes = lock("writes.lock")?;
        recover()?;
        return check(LIVE);
    }
    let password = password_line()?;
    if operation == "verify" {
        return container::read(&Lab, File::open(BACKUP)?, &password, None).map(|_| ());
    }
    let writes = lock("writes.lock")?;
    let since = Instant::now();
    recover()?;
    match operation.as_str() {
        "backup" | "backup-clone" | "backup-auto" => backup(
            &password,
            BACKUP,
            Some((writes, since)),
            &operation,
            &container::scan(Path::new(LIVE))?,
        ),
        "extract" => {
            ensure!(!Path::new("isolated").try_exists()?, "destination exists");
            fs::DirBuilder::new().mode(0o700).create(STAGE)?;
            let result = (|| -> Result<()> {
                container::read(&Lab, File::open(BACKUP)?, &password, Some(Path::new(STAGE)))?;
                check(STAGE)?;
                fs::rename(STAGE, "isolated")?;
                sync_dir().context("extracted, durability uncertain")
            })();
            clean()?;
            result
        }
        "restore" => {
            let rescue = password_line()?;
            if let Err(error) = restore(&password, &rescue) {
                recover().context("recovery incomplete, startup blocked")?;
                return Err(error);
            }
            Ok(())
        }
        _ => bail!("unknown lab operation"),
    }
}
