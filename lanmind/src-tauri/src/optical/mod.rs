pub mod output;

use std::fs::File;
use std::io::{Read, Seek, SeekFrom};
use std::path::PathBuf;
use std::sync::{Mutex, OnceLock};
use tauri::{AppHandle, Manager};
use uuid::Uuid;

const MAX_CHUNK: usize = 4 * 1024 * 1024;

#[derive(Clone)]
struct Selection {
    scope: crate::WorkspaceContext,
    revision: u64,
}

impl Selection {
    fn consume(state: &crate::AppState, scope: crate::WorkspaceContext, purpose: &str, path: &str) -> Result<Self,String> {
        let revision = crate::desktop_policy::revision(state,&scope)?;
        crate::desktop_policy::consume(state,&scope,purpose,path)?;
        Ok(Self {scope,revision})
    }

    fn check(&self,state:&crate::AppState) -> Result<(),String> {
        if crate::desktop_policy::revision(state,&self.scope)? != self.revision {return Err("APP_LOCKED".into());}
        Ok(())
    }
}

struct Source {
    file: File,
    length: u64,
    modified: std::time::SystemTime,
}

impl Source {
    fn open(path:&str) -> Result<Self,String> {
        let file=File::open(path).map_err(|e|e.to_string())?;
        let meta=file.metadata().map_err(|e|e.to_string())?;
        if !meta.is_file(){return Err("SOURCE_NOT_FILE".into());}
        Ok(Self{file,length:meta.len(),modified:meta.modified().map_err(|e|e.to_string())?})
    }
    fn unchanged(&self) -> Result<(),String> {
        let meta=self.file.metadata().map_err(|e|e.to_string())?;
        if self.length!=meta.len() || meta.modified().ok()!=Some(self.modified) {return Err("SOURCE_CHANGED".into());}
        Ok(())
    }
    fn read(&mut self,offset:u64,length:u32) -> Result<Vec<u8>,String> {
        if length as usize>MAX_CHUNK {return Err("CHUNK_TOO_LARGE".into());}
        if offset.checked_add(u64::from(length)).is_none_or(|end|end>self.length){return Err("INVALID_RANGE".into());}
        self.unchanged()?;
        self.file.seek(SeekFrom::Start(offset)).map_err(|e|e.to_string())?;
        let mut bytes=vec![0u8;length as usize];
        self.file.read_exact(&mut bytes).map_err(|e|e.to_string())?;
        self.unchanged()?;
        Ok(bytes)
    }
}

type Sources=std::collections::HashMap<String,(Selection, std::sync::Arc<Mutex<Source>>)>;
static SOURCES: OnceLock<Mutex<Sources>> = OnceLock::new();
fn sources() -> &'static Mutex<Sources> { SOURCES.get_or_init(|| Mutex::new(Sources::new())) }

pub fn deactivate() {
    if let Ok(mut items) = sources().lock() { items.clear(); }
    output::deactivate();
}

fn optical_root(app: &AppHandle) -> Result<PathBuf, String> {
    let root = app.path().app_data_dir().map_err(|error| error.to_string())?.join("optical");
    std::fs::create_dir_all(&root).map_err(|error| error.to_string())?;
    Ok(root)
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SourceInfo {
    pub source_id: String,
    pub size: u64,
}

#[tauri::command]
pub fn optical_source_open(state: tauri::State<'_, crate::AppState>, workspace_context: crate::WorkspaceContext, path: String) -> Result<SourceInfo, String> {
    let selection=Selection::consume(&state,workspace_context,"optical_source_open",&path)?;
    let source=Source::open(&path)?;
    let size=source.length;
    let source_id=Uuid::new_v4().simple().to_string();
    selection.check(&state)?;
    let mut items=sources().lock().map_err(|_|"SOURCE_LOCK_FAILED")?;
    if items.len()>=4 {return Err("SOURCE_BUSY".into());}
    items.insert(source_id.clone(),(selection,std::sync::Arc::new(Mutex::new(source))));
    Ok(SourceInfo{source_id,size})
}

#[tauri::command]
pub fn optical_source_read_range(state:tauri::State<'_,crate::AppState>,source_id:String,offset:u64,length:u32) -> Result<Vec<u8>,String> {
    let (selection,source)=sources().lock().map_err(|_|"SOURCE_LOCK_FAILED")?.get(&source_id).cloned().ok_or("SOURCE_NOT_FOUND")?;
    selection.check(&state)?;
    let bytes=source.lock().map_err(|_|"SOURCE_LOCK_FAILED")?.read(offset,length)?;
    selection.check(&state)?;
    Ok(bytes)
}

#[test]
fn source_pins_open_file_and_rejects_out_of_range_or_changed_reads() {
    let dir=tempfile::tempdir().unwrap();
    let path=dir.path().join("input.bin");
    std::fs::write(&path,b"123").unwrap();
    let mut source=Source::open(path.to_str().unwrap()).unwrap();
    assert_eq!(source.read(1,2).unwrap(),b"23");
    assert!(source.read(3,0).unwrap().is_empty());
    for (offset,length) in [(3,1),(4,0),(u64::MAX,2),(0,MAX_CHUNK as u32+1)] { assert!(source.read(offset,length).is_err()); }
    let moved=dir.path().join("moved.bin");
    std::fs::rename(&path,&moved).unwrap();
    std::fs::write(&path,b"456").unwrap();
    assert_eq!(source.read(0,3).unwrap(),b"123");
    std::fs::write(moved,b"1").unwrap();
    assert_eq!(source.read(0,1).unwrap_err(),"SOURCE_CHANGED");
}

#[tauri::command]
pub fn optical_source_close(source_id: String) -> Result<(), String> {
    sources().lock().map_err(|_| "SOURCE_LOCK_FAILED")?.remove(&source_id);
    Ok(())
}

#[tauri::command]
pub fn optical_cache_create(app: AppHandle, session_id: Option<String>) -> Result<String, String> {
    let id = session_id.filter(|value| !value.is_empty() && value.len() <= 96 && value.bytes().all(|byte| byte.is_ascii_alphanumeric() || byte == b'-' || byte == b'_')).unwrap_or_else(|| Uuid::new_v4().simple().to_string());
    let path = optical_root(&app)?.join("cache").join(&id);
    std::fs::create_dir_all(path.join("blocks")).map_err(|error| error.to_string())?;
    Ok(id)
}

#[tauri::command]
pub fn optical_cache_load(app: AppHandle, session_id: String) -> Result<bool, String> {
    let path = optical_root(&app)?.join("cache").join(safe_component(&session_id)?);
    Ok(path.is_dir())
}

fn safe_component(value: &str) -> Result<String, String> {
    if value.is_empty() || value.len() > 96 || !value.bytes().all(|byte| byte.is_ascii_alphanumeric() || byte == b'-' || byte == b'_') { return Err("INVALID_OPAQUE_ID".into()); }
    Ok(value.to_string())
}

fn safe_key(value: &str) -> Result<String, String> {
    if value.is_empty() || value.len() > 240 || value.starts_with('/') || value.contains("..") || value.contains('\\') || value.contains("//") || !value.bytes().all(|byte| byte.is_ascii_alphanumeric() || b"._/-".contains(&byte)) { return Err("INVALID_CACHE_KEY".into()); }
    Ok(value.to_string())
}

fn cache_path(app: &AppHandle, cache_id: &str, key: &str) -> Result<PathBuf, String> {
    Ok(optical_root(app)?.join("cache").join(safe_component(cache_id)?).join(safe_key(key)?))
}

#[tauri::command]
pub fn optical_cache_read(app: AppHandle, cache_id: String, key: String) -> Result<Option<Vec<u8>>, String> {
    let path = cache_path(&app, &cache_id, &key)?;
    match std::fs::read(path) { Ok(bytes) => Ok(Some(bytes)), Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(None), Err(error) => Err(error.to_string()) }
}

#[tauri::command]
pub fn optical_cache_write(app: AppHandle, cache_id: String, key: String, bytes: Vec<u8>) -> Result<(), String> {
    if bytes.len() > MAX_CHUNK { return Err("CHUNK_TOO_LARGE".into()); }
    let path = cache_path(&app, &cache_id, &key)?;
    if let Some(parent) = path.parent() { std::fs::create_dir_all(parent).map_err(|error| error.to_string())?; }
    let temporary = path.with_file_name(format!("{}.part",path.file_name().and_then(|name|name.to_str()).ok_or("INVALID_CACHE_KEY")?));
    std::fs::write(temporary, bytes).map_err(|error| error.to_string())?;
    Ok(())
}

#[tauri::command]
pub fn optical_cache_commit(app: AppHandle, cache_id: String, key: String) -> Result<(), String> {
    let path = cache_path(&app, &cache_id, &key)?;
    let temporary = path.with_file_name(format!("{}.part",path.file_name().and_then(|name|name.to_str()).ok_or("INVALID_CACHE_KEY")?));
    if !temporary.exists() { return Err("CACHE_PART_NOT_FOUND".into()); }
    std::fs::rename(temporary, path).map_err(|error| error.to_string())
}

#[tauri::command]
pub fn optical_cache_delete(app: AppHandle, cache_id: String, key: Option<String>) -> Result<(), String> {
    let root = optical_root(&app)?.join("cache").join(safe_component(&cache_id)?);
    if let Some(key) = key {
        let path = root.join(safe_key(&key)?);
        match std::fs::remove_file(path) { Ok(()) => Ok(()), Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(()), Err(error) => Err(error.to_string()) }
    } else {
        match std::fs::remove_dir_all(root) { Ok(()) => Ok(()), Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(()), Err(error) => Err(error.to_string()) }
    }
}

#[tauri::command]
pub fn optical_cache_keys(app: AppHandle, cache_id: String, prefix: String) -> Result<Vec<String>, String> {
    let root = optical_root(&app)?.join("cache").join(safe_component(&cache_id)?);
    let prefix = safe_key(&prefix)?;
    let mut output = Vec::new();
    fn walk(root: &std::path::Path, current: &std::path::Path, prefix: &str, output: &mut Vec<String>) -> Result<(), String> {
        if !current.exists() { return Ok(()); }
        for entry in std::fs::read_dir(current).map_err(|error| error.to_string())? {
            let entry = entry.map_err(|error| error.to_string())?;
            let path = entry.path();
            if path.is_dir() { walk(root, &path, prefix, output)?; }
            else if path.extension().and_then(|value| value.to_str()) != Some("part") {
                let relative = path.strip_prefix(root).map_err(|error| error.to_string())?.to_string_lossy().replace('\\', "/");
                if relative.starts_with(prefix) { output.push(relative); }
            }
        }
        Ok(())
    }
    walk(&root, &root, &prefix, &mut output)?;
    output.sort();
    Ok(output)
}
