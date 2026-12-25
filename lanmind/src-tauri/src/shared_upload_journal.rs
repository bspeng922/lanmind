//! Crash recovery is restricted to journaled files with the same identity.
use super::*;
use crate::workspace_scope::WorkspaceContext;
use rusqlite::params;
use std::sync::LazyLock;
static PROCESS: LazyLock<String> = LazyLock::new(|| Uuid::new_v4().to_string());
const RESERVED: u64 = 64 * 1024 * 1024;

pub(super) fn ensure_space(free: u64, reserved: u64, requested: u64) -> ShareResult<()> {
    let needed = reserved
        .checked_add(requested)
        .and_then(|size| size.checked_add(RESERVED));
    if needed.is_none_or(|size| size > free) {
        return Err(failure("LIMIT"));
    }
    Ok(())
}
#[cfg(unix)]
pub(super) fn free_space(dir: &Dir, _path: &Path) -> ShareResult<u64> {
    use std::os::fd::AsRawFd;
    let mut info = std::mem::MaybeUninit::<libc::statvfs>::uninit();
    // SAFETY: the borrowed directory stays open and fstatvfs initializes info on success.
    let info = unsafe {
        if libc::fstatvfs(dir.as_raw_fd(), info.as_mut_ptr()) != 0 {
            return Err(failure("IO"));
        }
        info.assume_init()
    };
    Ok((info.f_bavail as u64).saturating_mul(info.f_frsize as u64))
}
#[cfg(windows)]
pub(super) fn free_space(_dir: &Dir, path: &Path) -> ShareResult<u64> {
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::Storage::FileSystem::GetDiskFreeSpaceExW;
    let path: Vec<u16> = path
        .as_os_str()
        .encode_wide()
        .chain(std::iter::once(0))
        .collect();
    let mut available = 0;
    // SAFETY: null-terminated path and writable space for the result.
    if unsafe {
        GetDiskFreeSpaceExW(
            path.as_ptr(),
            &mut available,
            std::ptr::null_mut(),
            std::ptr::null_mut(),
        )
    } == 0
    {
        return Err(failure("IO"));
    }
    Ok(available)
}

pub(super) fn identity(file: &cap_std::fs::File) -> ShareResult<String> {
    use cap_fs_ext::MetadataExt;
    let meta = io(file.metadata())?;
    if !meta.is_file() {
        return Err(failure("PATH"));
    }
    Ok(format!(
        "{}:{}:{:?}",
        meta.dev(),
        meta.ino(),
        meta.created().ok()
    ))
}
pub(super) fn remove_owned(parent: &Dir, name: &str, expected: &str) -> ShareResult<()> {
    if !name
        .strip_prefix(".lanmind-upload-")
        .and_then(|v| v.strip_suffix(".part"))
        .is_some_and(|v| Uuid::parse_str(v).is_ok())
    {
        return Err(failure("PATH"));
    }
    let file = match parent.open_with(
        name,
        CapOptions::new().read(true).follow(FollowSymlinks::No),
    ) {
        Err(e) if e.kind() == ErrorKind::NotFound => return Ok(()),
        result => io(result)?,
    };
    if identity(&file)? == expected {
        io(parent.remove_file(name))?;
    }
    Ok(())
}
pub(super) fn register(
    db: &Database,
    scope: &WorkspaceContext,
    upload: &Upload,
) -> ShareResult<()> {
    db.conn
        .execute(
            "INSERT INTO local_upload_journal VALUES(?,?,?,?,?,?,?)",
            params![
                scope.workspace_id,
                scope.user_id,
                upload.share_id,
                upload.path,
                upload.temp,
                upload.identity,
                &*PROCESS
            ],
        )
        .map_err(|e| e.to_string())?;
    Ok(())
}
pub(super) fn forget(db: &Database, name: &str) -> ShareResult<()> {
    db.conn
        .execute("DELETE FROM local_upload_journal WHERE temp=?", [name])
        .map_err(|e| e.to_string())?;
    Ok(())
}
pub(super) fn recover(
    db: &Arc<Mutex<Database>>,
    scope: &WorkspaceContext,
    roots: &HashMap<String, Root>,
) -> ShareResult<()> {
    let pending = {
        let db = db.lock().map_err(|_| failure("IO"))?;
        db.conn.execute_batch("CREATE TABLE IF NOT EXISTS local_upload_journal(workspace_id TEXT NOT NULL,user_id TEXT NOT NULL,share TEXT NOT NULL,path TEXT NOT NULL,temp TEXT PRIMARY KEY,identity TEXT NOT NULL,process TEXT NOT NULL)").map_err(|e|e.to_string())?;
        let mut query=db.conn.prepare("SELECT share,path,temp,identity FROM local_upload_journal WHERE workspace_id=? AND user_id=? AND process<>? LIMIT 512").map_err(|e|e.to_string())?;
        let rows = query
            .query_map(params![scope.workspace_id, scope.user_id, &*PROCESS], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, String>(2)?,
                    r.get::<_, String>(3)?,
                ))
            })
            .map_err(|e| e.to_string())?;
        rows.collect::<Result<Vec<_>, _>>()
            .map_err(|e| e.to_string())?
    };
    for (share, path, name, expected) in pending {
        let Some(root) = roots
            .get(&share)
            .filter(|r| r.saved.writable && r.file_name.is_none())
        else {
            continue;
        };
        let Ok(relative) = root.resolve(&path) else {
            continue;
        };
        let Ok(parent) = root.dir.open_dir(relative) else {
            continue;
        };
        if remove_owned(&parent, &name, &expected).is_ok() {
            let db = db.lock().map_err(|_| failure("IO"))?;
            forget(&db, &name)?;
        }
    }
    Ok(())
}
#[test]
fn quota_exact_edge_and_overflow() {
    assert!(ensure_space(RESERVED + 10, 6, 4).is_ok());
    assert!(ensure_space(RESERVED + 9, 6, 4).is_err());
    assert!(ensure_space(u64::MAX, u64::MAX, 1).is_err());
}
