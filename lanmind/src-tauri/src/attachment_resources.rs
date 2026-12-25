use std::collections::{HashMap, HashSet};
use std::fs::{self, File, Metadata};
use std::io::{self, Read, Write};
use std::path::{Component, Path, PathBuf};
use std::sync::{Arc, Mutex};

use base64::Engine;
use pulldown_cmark::{Event, Options, Parser, Tag};
use rusqlite::params;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use tauri::{Manager, ResourceId, State, Webview};

use crate::db::Database;
use crate::file_server::scoped_file_path;
use crate::models::ProjectFileRecord;
use crate::workspace_scope::WorkspaceContext;
use crate::AppState;

// Legacy offline caches can exceed the current 50 MiB upload limit.
const MAX_WIKI_RESTORE: u64 = 256 * 1024 * 1024;
const CACHE_CHUNK_BYTES: usize = 1024 * 1024;

#[derive(Clone, Copy, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
enum ResourceStatus {
    Missing,
    Remote,
    Unreferenced,
}

#[derive(Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
enum ResourceSource {
    Wiki { id: String, title: String },
    Project { id: String, title: String },
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ResourceEntry {
    id: String,
    name: String,
    status: ResourceStatus,
    source: Option<ResourceSource>,
    storage_name: Option<String>,
    size_bytes: Option<u64>,
    fingerprint: Option<String>,
    wiki: bool,
    restorable: bool,
}

struct Resource {
    entry: ResourceEntry,
    path: PathBuf,
    project_file: Option<ProjectFileRecord>,
    register_wiki: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ResourceScan {
    directory: PathBuf,
    entries: Vec<ResourceEntry>,
}

#[derive(Deserialize)]
pub(crate) struct CleanupSelection {
    id: String,
    fingerprint: String,
}

#[derive(Serialize)]
pub(crate) struct CleanupResult {
    removed: usize,
    skipped: usize,
    failed: usize,
}

fn error(err: impl std::fmt::Display) -> String {
    err.to_string()
}

fn managed_metadata(root: &Path, target: &Path) -> Result<Option<Metadata>, String> {
    let relative = target
        .strip_prefix(root)
        .map_err(|_| "ATTACHMENT_PATH_UNAVAILABLE")?;
    let mut current = root.to_path_buf();
    let mut metadata = fs::symlink_metadata(&current).map_err(error)?;
    for component in relative.components() {
        let Component::Normal(name) = component else {
            return Err("ATTACHMENT_PATH_UNAVAILABLE".into());
        };
        if !metadata.is_dir()
            || is_link(&metadata)
            || (cfg!(windows) && name.to_string_lossy().contains(':'))
        {
            return Err("ATTACHMENT_PATH_UNAVAILABLE".into());
        }
        current.push(name);
        metadata = match fs::symlink_metadata(&current) {
            Ok(value) => value,
            Err(err) if err.kind() == io::ErrorKind::NotFound => return Ok(None),
            Err(err) => return Err(error(err)),
        };
    }
    if is_link(&metadata) {
        return Err("ATTACHMENT_PATH_UNAVAILABLE".into());
    }
    Ok(Some(metadata))
}

fn is_link(metadata: &Metadata) -> bool {
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        if metadata.file_attributes() & 0x400 != 0 {
            return true; // FILE_ATTRIBUTE_REPARSE_POINT: includes directory junctions.
        }
    }
    metadata.file_type().is_symlink()
}

fn file_metadata(root: &Path, path: &Path) -> Result<Option<Metadata>, String> {
    match managed_metadata(root, path)? {
        Some(metadata) if !metadata.is_file() => Err("ATTACHMENT_PATH_UNAVAILABLE".into()),
        value => Ok(value),
    }
}

fn storage_name(path: &Path, display_name: &str) -> Option<String> {
    path.file_name()?
        .to_str()
        .filter(|name| *name != display_name)
        .map(str::to_owned)
}

fn fingerprint(meta: &Metadata) -> Option<String> {
    Some(format!("{}:{:?}", meta.len(), meta.modified().ok()?))
}

fn wiki_destination(destination: &str) -> Option<String> {
    let destination = destination.replace("&amp;", "&");
    let mut path = destination.trim().split(['?', '#']).next()?;
    while let Some(relative) = path.strip_prefix("./").or_else(|| path.strip_prefix("../")) {
        path = relative;
    }
    let name = path.trim_start_matches('/').strip_prefix("assets/")?;
    let name = crate::web_server::percent_decode_str(name);
    crate::web_server::wiki_asset_name(&name).filter(|clean| *clean == name)?;
    Some(name)
}

fn wiki_links(content: &str) -> HashSet<String> {
    let mut links = HashSet::new();
    for event in Parser::new_ext(content, Options::all()) {
        match event {
            Event::Start(Tag::Image { dest_url, .. } | Tag::Link { dest_url, .. }) => {
                links.extend(wiki_destination(&dest_url));
            }
            Event::Html(html) | Event::InlineHtml(html) => {
                // The editor also emits HTML links and images. Keep quoted values together.
                let mut value = String::new();
                let mut quote = None;
                for ch in html.chars() {
                    if quote == Some(ch) {
                        links.extend(wiki_destination(&value));
                        quote = None;
                        value.clear();
                    } else if quote.is_some() {
                        value.push(ch);
                    } else if matches!(ch, '\'' | '"') {
                        quote = Some(ch);
                    } else if ch.is_whitespace() || matches!(ch, '=' | '>') {
                        links.extend(wiki_destination(&value));
                        value.clear();
                    } else {
                        value.push(ch);
                    }
                }
            }
            _ => {}
        }
    }
    links
}

fn wiki_reference_key(name: &str) -> String {
    #[cfg(windows)]
    let name = name.trim_end_matches([' ', '.']);
    name.to_lowercase()
}

fn protected_wiki_links(
    db: &Database,
    workspace_id: &str,
    cached_snapshots: &[String],
) -> Result<HashSet<String>, String> {
    let mut protected = HashSet::new();
    let mut add_links = |content: &str| {
        protected.extend(
            wiki_links(content)
                .into_iter()
                .map(|name| wiki_reference_key(&name)),
        );
    };
    let mut deleted_pages = HashSet::new();
    // Include active pages the current user cannot read without exposing their contents.
    let mut stmt = db
        .conn
        .prepare("SELECT id, CASE WHEN deleted=0 THEN payload_json END FROM wiki_documents WHERE workspace_id=?")
        .map_err(error)?;
    let rows = stmt
        .query_map(params![workspace_id], |row| {
            Ok((row.get::<_, String>(0)?, row.get::<_, Option<String>>(1)?))
        })
        .map_err(error)?;
    for row in rows {
        let (id, raw) = row.map_err(error)?;
        let Some(raw) = raw else {
            deleted_pages.insert(id);
            continue;
        };
        let page: Value = serde_json::from_str(&raw).map_err(error)?;
        if let Some(content) = page["content"].as_str() {
            add_links(content);
        }
    }

    for raw in cached_snapshots {
        let Ok(snapshot) = serde_json::from_str::<Value>(raw) else {
            add_links(raw);
            continue;
        };
        let pages = snapshot["documents"]
            .as_array()
            .or_else(|| snapshot.as_array())
            .map_or_else(|| std::slice::from_ref(&snapshot), Vec::as_slice);
        for page in pages {
            let id = page["documentId"].as_str().or_else(|| page["id"].as_str());
            // Deleted pages cannot be reopened to restore one of their snapshots.
            if id.is_some_and(|id| deleted_pages.contains(id)) {
                continue;
            }
            if let Some(content) = page["content"].as_str() {
                add_links(content);
            }
        }
    }
    Ok(protected)
}

fn wiki_path(root: &Path, wiki_root: &Path, stored: &str) -> Result<PathBuf, String> {
    let preferred = wiki_root.join(stored);
    let legacy = wiki_root.join("scoped").join(stored);
    if file_metadata(root, &preferred)?.is_some() {
        Ok(preferred)
    } else if file_metadata(root, &legacy)?.is_some() || Path::new(stored).components().count() == 1
    {
        Ok(legacy)
    } else {
        Ok(preferred)
    }
}

fn wiki_resources(
    db: &Database,
    root: &Path,
    scope: &WorkspaceContext,
    protected_texts: &[String],
) -> Result<Vec<Resource>, String> {
    if !db.feature_enabled("wiki") {
        return Ok(Vec::new());
    }
    let wiki_root = root.join("wiki_assets");
    let mut visible_links = HashMap::new();
    for page in db.wiki_pages(&scope.user_id)? {
        if let (Some(id), Some(title), Some(content)) = (
            page["id"].as_str(),
            page["title"].as_str(),
            page["content"].as_str(),
        ) {
            for name in wiki_links(content) {
                let editable = page["isLocked"] != true;
                let link = visible_links
                    .entry(name)
                    .or_insert_with(|| (id.to_owned(), title.to_owned(), editable));
                if editable && !link.2 {
                    *link = (id.to_owned(), title.to_owned(), true);
                }
            }
        }
    }

    let protected = protected_wiki_links(db, &scope.workspace_id, protected_texts)?;

    let mut stmt = db
        .conn
        .prepare("SELECT name,file_id,owner_id FROM wiki_assets WHERE workspace_id=?")
        .map_err(error)?;
    let rows = stmt
        .query_map(params![scope.workspace_id], |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, String>(1)?,
                row.get::<_, String>(2)?,
            ))
        })
        .map_err(error)?;
    let mut registered = HashMap::new();
    for row in rows {
        let (name, stored, owner) = row.map_err(error)?;
        registered.insert(name, (stored, owner));
    }

    let names: HashSet<_> = visible_links.keys().chain(registered.keys()).collect();
    let mut result = Vec::new();
    for name in names {
        if crate::web_server::wiki_asset_name(name).is_none_or(|clean| clean != name) {
            continue;
        }
        let link = visible_links.get(name);
        let source = link.map(|(id, title, _)| ResourceSource::Wiki {
            id: id.clone(),
            title: title.clone(),
        });
        let record = registered.get(name);
        let owned = record.is_some_and(|(_, owner)| owner == &scope.user_id);
        if source.is_none() && !owned {
            continue;
        }
        let expected = Database::asset_storage_rel(&scope.workspace_id, name);
        let stored = record.map_or(expected.as_str(), |(stored, _)| stored.as_str());
        if stored != expected && uuid::Uuid::parse_str(stored).is_err() {
            continue;
        }
        let Ok(path) = wiki_path(root, &wiki_root, stored) else {
            continue;
        };
        let Ok(metadata) = file_metadata(root, &path) else {
            continue;
        };
        let missing = source.is_some() && (metadata.is_none() || record.is_none());
        let unreferenced = owned
            && source.is_none()
            && metadata.is_some()
            && !protected.contains(&wiki_reference_key(name));
        if !missing && !unreferenced {
            continue;
        }
        result.push(Resource {
            entry: ResourceEntry {
                id: format!("wiki:{name}"),
                name: name.clone(),
                status: if missing {
                    ResourceStatus::Missing
                } else {
                    ResourceStatus::Unreferenced
                },
                source,
                storage_name: storage_name(&path, name),
                size_bytes: metadata.as_ref().map(Metadata::len),
                fingerprint: metadata.as_ref().and_then(fingerprint),
                wiki: true,
                restorable: missing
                    && (owned
                        || (link.is_some_and(|(_, _, editable)| *editable)
                            && record.is_none_or(|(_, owner)| owner.is_empty()))),
            },
            path,
            project_file: None,
            register_wiki: record.is_none(),
        });
    }
    Ok(result)
}

fn project_file_id(name: &str) -> bool {
    name.strip_prefix("pf-")
        .is_some_and(|id| id.len() == 32 && id.bytes().all(|byte| byte.is_ascii_hexdigit()))
}

fn remote_source(node: &str, local: &str) -> bool {
    if node.is_empty() || node == local {
        return false;
    }
    match (node.rsplit_once('@'), local.rsplit_once('@')) {
        (Some((_, source_device)), Some((_, local_device))) => source_device != local_device,
        _ => true,
    }
}

fn project_resources(
    db: &Database,
    root: &Path,
    project_root: &Path,
    scope: &WorkspaceContext,
    local_node: &str,
) -> Result<Vec<Resource>, String> {
    let mut result = Vec::new();
    for project in db.projects(Some(&scope.user_id))? {
        let source = || ResourceSource::Project {
            id: project.id.clone(),
            title: project.name.clone(),
        };
        let mut referenced = HashSet::new();
        for file in db.project_files(&project.id)? {
            let path = scoped_file_path(project_root, &scope.workspace_id, &project.id, &file.id);
            // Normalize aliases before comparing directory entries on case-insensitive volumes.
            if let Some(name) = path.file_name() {
                referenced.insert(name.to_string_lossy().to_lowercase());
            }
            if !file_metadata(root, &path).is_ok_and(|meta| meta.is_none()) {
                continue;
            }
            let status = if remote_source(&file.source_node_id, local_node) {
                ResourceStatus::Remote
            } else {
                ResourceStatus::Missing
            };
            result.push(Resource {
                entry: ResourceEntry {
                    id: format!("project:{}:{}", project.id, file.id),
                    name: file.name.clone(),
                    status,
                    source: Some(source()),
                    storage_name: storage_name(&path, &file.name),
                    size_bytes: Some(file.size_bytes),
                    fingerprint: None,
                    wiki: false,
                    restorable: true,
                },
                path,
                project_file: Some(file),
                register_wiki: false,
            });
        }
        if project.created_by != scope.user_id && !project.admins.contains(&scope.user_id) {
            continue;
        }
        let probe = scoped_file_path(project_root, &scope.workspace_id, &project.id, "file");
        let directory = probe.parent().ok_or("ATTACHMENT_PATH_UNAVAILABLE")?;
        if !managed_metadata(root, directory)
            .is_ok_and(|meta| meta.is_some_and(|meta| meta.is_dir()))
        {
            continue;
        }
        for item in fs::read_dir(directory).map_err(error)? {
            let item = item.map_err(error)?;
            let Some(name) = item.file_name().into_string().ok() else {
                continue;
            };
            if !project_file_id(&name) || referenced.contains(&name.to_lowercase()) {
                continue;
            }
            let path = item.path();
            let Ok(Some(meta)) = file_metadata(root, &path) else {
                continue;
            };
            result.push(Resource {
                entry: ResourceEntry {
                    id: format!("project:{}:{name}", project.id),
                    name,
                    status: ResourceStatus::Unreferenced,
                    source: Some(source()),
                    storage_name: None,
                    size_bytes: Some(meta.len()),
                    fingerprint: fingerprint(&meta),
                    wiki: false,
                    restorable: false,
                },
                path,
                project_file: None,
                register_wiki: false,
            });
        }
    }
    Ok(result)
}

fn resources(
    db: &Database,
    project_root: &Path,
    scope: &WorkspaceContext,
    local_node: &str,
    protected_texts: &[String],
) -> Result<Vec<Resource>, String> {
    let root = project_root.parent().ok_or("ATTACHMENT_PATH_UNAVAILABLE")?;
    let mut entries = wiki_resources(db, root, scope, protected_texts)?;
    entries.extend(project_resources(
        db,
        root,
        project_root,
        scope,
        local_node,
    )?);
    Ok(entries)
}

#[tauri::command]
pub(crate) async fn scan_attachment_resources(
    state: State<'_, AppState>,
    workspace_context: WorkspaceContext,
    protected_texts: Vec<String>,
) -> Result<ResourceScan, String> {
    let local_node = state.network.lock().map_err(error)?.node_id.clone();
    let project_root = state.file_server.storage_root().to_owned();
    let db = state.db.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let db = db.lock().map_err(error)?;
        db.validate_workspace_context(&workspace_context)?;
        let mut entries: Vec<_> = resources(
            &db,
            &project_root,
            &workspace_context,
            &local_node,
            &protected_texts,
        )?
        .into_iter()
        .map(|entry| entry.entry)
        .collect();
        entries.sort_by(|a, b| a.name.cmp(&b.name).then_with(|| a.id.cmp(&b.id)));
        Ok(ResourceScan {
            directory: project_root
                .parent()
                .ok_or("ATTACHMENT_PATH_UNAVAILABLE")?
                .to_owned(),
            entries,
        })
    })
    .await
    .map_err(error)?
}

#[tauri::command]
pub(crate) async fn clean_attachment_resources(
    state: State<'_, AppState>,
    workspace_context: WorkspaceContext,
    selection: Vec<CleanupSelection>,
    protected_texts: Vec<String>,
) -> Result<CleanupResult, String> {
    let local_node = state.network.lock().map_err(error)?.node_id.clone();
    let project_root = state.file_server.storage_root().to_owned();
    let db = state.db.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let db = db.lock().map_err(error)?;
        db.validate_workspace_context(&workspace_context)?;
        let root = project_root.parent().ok_or("ATTACHMENT_PATH_UNAVAILABLE")?;
        let candidates: HashMap<_, _> = resources(
            &db,
            &project_root,
            &workspace_context,
            &local_node,
            &protected_texts,
        )?
        .into_iter()
        .filter(|entry| entry.entry.status == ResourceStatus::Unreferenced)
        .map(|entry| (entry.entry.id, entry.path))
        .collect();
        let mut result = CleanupResult {
            removed: 0,
            skipped: 0,
            failed: 0,
        };
        let mut seen = HashSet::new();
        for item in selection {
            if !seen.insert(item.id.clone()) {
                continue;
            }
            let Some(path) = candidates.get(&item.id) else {
                result.skipped += 1;
                continue;
            };
            let current = file_metadata(root, path)
                .ok()
                .flatten()
                .and_then(|meta| fingerprint(&meta));
            if current.as_deref() != Some(&item.fingerprint) {
                result.skipped += 1;
            } else if trash::delete(path).is_ok() {
                result.removed += 1;
            } else {
                result.failed += 1;
            }
        }
        Ok(result)
    })
    .await
    .map_err(error)?
}

#[tauri::command]
pub(crate) async fn reveal_attachment_directory(
    state: State<'_, AppState>,
    workspace_context: WorkspaceContext,
    id: String,
) -> Result<(), String> {
    let local_node = state.network.lock().map_err(error)?.node_id.clone();
    let project_root = state.file_server.storage_root().to_owned();
    let db = state.db.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let db = db.lock().map_err(error)?;
        db.validate_workspace_context(&workspace_context)?;
        let resource = resources(&db, &project_root, &workspace_context, &local_node, &[])?
            .into_iter()
            .find(|resource| resource.entry.id == id)
            .ok_or("ATTACHMENT_PATH_UNAVAILABLE")?;
        let root = project_root.parent().ok_or("ATTACHMENT_PATH_UNAVAILABLE")?;
        let directory = resource
            .path
            .parent()
            .ok_or("ATTACHMENT_PATH_UNAVAILABLE")?;
        prepare_directory(root, directory)?;
        crate::file_location::open_directory(directory)
    })
    .await
    .map_err(error)?
}

fn prepare_directory(root: &Path, directory: &Path) -> Result<(), String> {
    if managed_metadata(root, directory)?.is_none() {
        fs::create_dir_all(directory).map_err(error)?;
    }
    if !managed_metadata(root, directory)?.is_some_and(|metadata| metadata.is_dir()) {
        return Err("ATTACHMENT_PATH_UNAVAILABLE".into());
    }
    Ok(())
}

#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub(crate) enum Replacement {
    File { path: PathBuf },
    Cache { rid: ResourceId },
}

fn write_selected_file(
    path: &Path,
    temporary: &mut tempfile::NamedTempFile,
    project_file: Option<&ProjectFileRecord>,
) -> Result<(), String> {
    let metadata = fs::metadata(path).map_err(|_| "ATTACHMENT_FILE_UNAVAILABLE")?;
    if !metadata.is_file() {
        return Err("ATTACHMENT_FILE_UNAVAILABLE".into());
    }
    if project_file.is_none() && metadata.len() > MAX_WIKI_RESTORE { return Err("ATTACHMENT_FILE_MISMATCH".into()); }
    let expected_size = project_file.map_or(metadata.len(), |file| file.size_bytes);
    if metadata.len() != expected_size {
        return Err("ATTACHMENT_FILE_MISMATCH".into());
    }
    let input = File::open(path).map_err(|_| "ATTACHMENT_FILE_UNAVAILABLE")?;
    let copied = io::copy(
        &mut input.take(expected_size.saturating_add(1)),
        temporary.as_file_mut(),
    )
    .map_err(error)?;
    if copied != expected_size {
        return Err(if project_file.is_some() {
            "ATTACHMENT_FILE_MISMATCH"
        } else {
            "ATTACHMENT_FILE_UNAVAILABLE"
        }
        .into());
    }
    temporary.flush().map_err(error)?;
    if let Some(file) = project_file {
        if !crate::network::sha256_file(temporary.path())?.eq_ignore_ascii_case(&file.sha256) {
            return Err("ATTACHMENT_FILE_MISMATCH".into());
        }
    }
    Ok(())
}

fn find_restorable_resource(
    db: &Database,
    project_root: &Path,
    scope: &WorkspaceContext,
    local_node: &str,
    id: &str,
) -> Result<Resource, String> {
    db.validate_workspace_context(scope)?;
    resources(db, project_root, scope, local_node, &[])?
        .into_iter()
        .find(|resource| resource.entry.id == id && resource.entry.restorable)
        .ok_or_else(|| "ATTACHMENT_PATH_UNAVAILABLE".into())
}

struct RestoreTarget {
    scope: WorkspaceContext,
    original: Resource,
}

impl RestoreTarget {
    fn resolve(
        db: &Mutex<Database>,
        project_root: &Path,
        scope: WorkspaceContext,
        local_node: &str,
        id: &str,
    ) -> Result<Self, String> {
        let db = db.lock().map_err(error)?;
        let original = find_restorable_resource(&db, project_root, &scope, local_node, id)?;
        Ok(Self { scope, original })
    }

    fn install(
        self,
        db: &Mutex<Database>,
        project_root: &Path,
        local_node: &str,
        temporary: tempfile::NamedTempFile,
    ) -> Result<(), String> {
        let Self { scope, original } = self;
        let root = project_root.parent().ok_or("ATTACHMENT_PATH_UNAVAILABLE")?;
        // Recheck the reference and permissions after staging, before installing the file.
        let db = db.lock().map_err(error)?;
        let current =
            find_restorable_resource(&db, project_root, &scope, local_node, &original.entry.id)?;
        if current.path != original.path
            || current
                .project_file
                .as_ref()
                .map(|file| (&file.sha256, file.size_bytes))
                != original
                    .project_file
                    .as_ref()
                    .map(|file| (&file.sha256, file.size_bytes))
        {
            return Err("ATTACHMENT_PATH_UNAVAILABLE".into());
        }
        let existing = file_metadata(root, &current.path)?;
        let mut installed = false;
        if existing.is_none() {
            let parent = current.path.parent().ok_or("ATTACHMENT_PATH_UNAVAILABLE")?;
            prepare_directory(root, parent)?;
            if file_metadata(root, &current.path)?.is_some() {
                return Err("ATTACHMENT_PATH_UNAVAILABLE".into());
            }
            temporary.persist_noclobber(&current.path).map_err(error)?;
            installed = true;
        } else if !current.register_wiki
            || crate::network::sha256_file(&current.path)?
                != crate::network::sha256_file(temporary.path())?
        {
            return Err("ATTACHMENT_PATH_UNAVAILABLE".into());
        }
        if current.register_wiki {
            let stored = Database::asset_storage_rel(&scope.workspace_id, &current.entry.name);
            if let Err(err) = db.conn.execute(
                "INSERT INTO wiki_assets VALUES(?,?,?,?)",
                params![
                    scope.workspace_id,
                    current.entry.name,
                    stored,
                    scope.user_id
                ],
            ) {
                if installed {
                    let _ = fs::remove_file(&current.path);
                }
                return Err(error(err));
            }
        }
        Ok(())
    }
}

struct CacheRestore {
    target: RestoreTarget,
    size_bytes: u64,
    temporary: Mutex<tempfile::NamedTempFile>,
}

impl tauri::Resource for CacheRestore {}

impl CacheRestore {
    fn new(target: RestoreTarget, root: &Path, size_bytes: u64) -> Result<Self, String> {
        if !target.original.entry.wiki || size_bytes > MAX_WIKI_RESTORE {
            return Err("ATTACHMENT_CACHE_UNAVAILABLE".into());
        }
        let temporary = tempfile::NamedTempFile::new_in(root).map_err(error)?;
        Ok(Self {
            target,
            size_bytes,
            temporary: Mutex::new(temporary),
        })
    }

    fn append(&self, offset: u64, base64: &str) -> Result<(), String> {
        if base64.len() > CACHE_CHUNK_BYTES.div_ceil(3) * 4 {
            return Err("ATTACHMENT_CACHE_UNAVAILABLE".into());
        }
        let bytes = base64::engine::general_purpose::STANDARD
            .decode(base64)
            .map_err(|_| "ATTACHMENT_CACHE_UNAVAILABLE")?;
        let mut temporary = self.temporary.lock().map_err(error)?;
        let written = temporary.as_file().metadata().map_err(error)?.len();
        if offset != written
            || bytes.is_empty()
            || bytes.len() > CACHE_CHUNK_BYTES
            || bytes.len() as u64 > self.size_bytes.saturating_sub(written)
        {
            return Err("ATTACHMENT_CACHE_UNAVAILABLE".into());
        }
        temporary.write_all(&bytes).map_err(error)
    }

    fn finish(
        self,
        scope: &WorkspaceContext,
        id: &str,
    ) -> Result<(RestoreTarget, tempfile::NamedTempFile), String> {
        if &self.target.scope != scope || self.target.original.entry.id != id {
            return Err("ATTACHMENT_PATH_UNAVAILABLE".into());
        }
        let mut temporary = self.temporary.into_inner().map_err(error)?;
        temporary.flush().map_err(error)?;
        if temporary.as_file().metadata().map_err(error)?.len() != self.size_bytes {
            return Err("ATTACHMENT_CACHE_UNAVAILABLE".into());
        }
        Ok((self.target, temporary))
    }
}

#[tauri::command]
pub(crate) async fn begin_attachment_cache_restore(
    state: State<'_, AppState>,
    webview: Webview,
    workspace_context: WorkspaceContext,
    id: String,
    size_bytes: u64,
) -> Result<ResourceId, String> {
    let local_node = state.network.lock().map_err(error)?.node_id.clone();
    let project_root = state.file_server.storage_root().to_owned();
    let db = state.db.clone();
    let cache = tauri::async_runtime::spawn_blocking(move || {
        let root = project_root.parent().ok_or("ATTACHMENT_PATH_UNAVAILABLE")?;
        let target =
            RestoreTarget::resolve(&db, &project_root, workspace_context, &local_node, &id)?;
        CacheRestore::new(target, root, size_bytes)
    })
    .await
    .map_err(error)??;
    Ok(webview.resources_table().add(cache))
}

#[tauri::command]
pub(crate) async fn append_attachment_cache_restore(
    webview: Webview,
    rid: ResourceId,
    offset: u64,
    base64: String,
) -> Result<(), String> {
    let cache = webview
        .resources_table()
        .get::<CacheRestore>(rid)
        .map_err(|_| "ATTACHMENT_CACHE_UNAVAILABLE")?;
    tauri::async_runtime::spawn_blocking(move || cache.append(offset, &base64))
        .await
        .map_err(error)?
}

#[tauri::command]
pub(crate) async fn restore_attachment_resource(
    state: State<'_, AppState>,
    webview: Webview,
    workspace_context: WorkspaceContext,
    id: String,
    replacement: Replacement,
) -> Result<(), String> {
    let local_node = state.network.lock().map_err(error)?.node_id.clone();
    let project_root = state.file_server.storage_root().to_owned();
    let db = state.db.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let (target, temporary) = match replacement {
            Replacement::File { path } => {
                let target = RestoreTarget::resolve(
                    &db,
                    &project_root,
                    workspace_context,
                    &local_node,
                    &id,
                )?;
                let root = project_root.parent().ok_or("ATTACHMENT_PATH_UNAVAILABLE")?;
                let mut temporary = tempfile::NamedTempFile::new_in(root).map_err(error)?;
                write_selected_file(&path, &mut temporary, target.original.project_file.as_ref())?;
                (target, temporary)
            }
            Replacement::Cache { rid } => {
                let cache = webview
                    .resources_table()
                    .take::<CacheRestore>(rid)
                    .map_err(|_| "ATTACHMENT_CACHE_UNAVAILABLE")?;
                Arc::try_unwrap(cache)
                    .map_err(|_| "ATTACHMENT_CACHE_UNAVAILABLE")?
                    .finish(&workspace_context, &id)?
            }
        };
        target.install(&db, &project_root, &local_node, temporary)
    })
    .await
    .map_err(error)?
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn wiki_references_protect_local_files_and_report_missing_pages() {
        let directory = tempfile::tempdir().unwrap();
        let project_root = directory.path().join("projects");
        let wiki_root = directory.path().join("wiki_assets");
        let db = Database::open(Path::new(":memory:")).unwrap();
        let scope = db.workspace_context().unwrap();

        for name in [
            "orphan.png",
            "mentioned.png",
            "history.png",
            "draft.png",
            "private.png",
            "deleted.png",
            "active 中文.png",
            "missing.png",
        ] {
            db.store_wiki_asset(&wiki_root, name, b"content", &scope.user_id)
                .unwrap();
        }
        db.write_wiki_page(&json!({
            "id": "active", "title": "Active",
            "content": "We received mentioned.png.\n\n![x][attachment]\n\n[attachment]: assets/active%20%E4%B8%AD%E6%96%87.png\n\n<a href=\"../assets/missing.png\">missing</a>"
        }), None, &scope.user_id).unwrap();
        db.conn.execute(
            "INSERT INTO workspace_members VALUES(?, 'another-user', 'member', 'member', '', NULL, NULL)",
            [&scope.workspace_id],
        ).unwrap();
        let private_project = db
            .create_project(json!({ "name": "Private" }), "another-user")
            .unwrap();
        db.write_wiki_page(
            &json!({ "id": "private", "title": "Private", "projectId": private_project.id,
                "content": "<img src=\"./assets/private.png\">" }),
            None,
            "another-user",
        )
        .unwrap();
        assert!(!db
            .wiki_pages(&scope.user_id)
            .unwrap()
            .iter()
            .any(|page| page["id"] == "private"));
        let deleted = db
            .write_wiki_page(
                &json!({ "id": "deleted", "title": "Deleted", "content": "![](assets/deleted.png)" }),
                None,
                &scope.user_id,
            )
            .unwrap();
        db.save_wiki_changes(
            &json!({
                "changes": [],
                "deletions": [{ "id": "deleted", "expectedVersion": deleted["version"] }]
            }),
            &scope.user_id,
        )
        .unwrap();
        fs::remove_file(wiki_root.join(Database::asset_storage_rel(
            &scope.workspace_id,
            "missing.png",
        )))
        .unwrap();

        let protected = [
            json!([
                { "documentId": "active", "content": "![](assets/history.png)" },
                { "documentId": "deleted", "content": "![](assets/deleted.png)" },
            ]),
            json!({ "documents": [deleted] }),
            json!({ "content": "<img src=\"/assets/draft.png\">" }),
        ]
        .map(|value| value.to_string());
        let entries = resources(&db, &project_root, &scope, "user@device", &protected).unwrap();
        let unreferenced: HashSet<_> = entries
            .iter()
            .filter(|item| item.entry.status == ResourceStatus::Unreferenced)
            .map(|item| item.entry.name.as_str())
            .collect();
        assert_eq!(
            unreferenced,
            HashSet::from(["orphan.png", "mentioned.png", "deleted.png"])
        );
        assert_eq!(entries.len(), 4);
        let missing = entries
            .iter()
            .find(|item| item.entry.name == "missing.png")
            .unwrap();
        assert!(missing.entry.status == ResourceStatus::Missing && missing.entry.restorable);
        assert!(
            matches!(&missing.entry.source, Some(ResourceSource::Wiki { id, .. }) if id == "active")
        );
        let orphan = entries
            .iter()
            .find(|item| item.entry.name == "orphan.png")
            .unwrap();
        assert!(
            orphan.entry.status == ResourceStatus::Unreferenced
                && orphan.entry.fingerprint.is_some()
        );

        // A reference saved between scan and clean removes the file from the candidates.
        db.write_wiki_page(
            &json!({ "id": "new", "title": "New", "content": "![](assets/orphan.png)" }),
            None,
            &scope.user_id,
        )
        .unwrap();
        let rescanned = resources(&db, &project_root, &scope, "user@device", &protected).unwrap();
        assert_eq!(rescanned.len(), 3);
        assert!(!rescanned.iter().any(|item| item.entry.name == "orphan.png"));
        assert!(orphan.path.is_file());
    }

    #[test]
    fn restores_a_wiki_attachment_over_100_mib_from_file_and_cache() {
        let directory = tempfile::tempdir().unwrap();
        let root = directory.path();
        let project_root = root.join("projects");
        let wiki_root = root.join("wiki_assets");
        let db = Mutex::new(Database::open(Path::new(":memory:")).unwrap());
        let scope = db.lock().unwrap().workspace_context().unwrap();
        db.lock().unwrap().write_wiki_page(
            &json!({ "id": "doc", "title": "Document", "content": "[Attachment](assets/large.bin)" }),
            None,
            &scope.user_id,
        ).unwrap();

        let source = root.join("original.bin");
        let chunk = vec![0xa5; CACHE_CHUNK_BYTES];
        let tail = b"\xff\0tail";
        let chunk_count = 100;
        let size = (chunk_count * chunk.len() + tail.len()) as u64;
        {
            let mut source = File::create(&source).unwrap();
            for _ in 0..chunk_count {
                source.write_all(&chunk).unwrap();
            }
            source.write_all(tail).unwrap();
        }
        let expected_hash = crate::network::sha256_file(&source).unwrap();
        let local_node = "user@device";
        let id = "wiki:large.bin";
        let resolve =
            || RestoreTarget::resolve(&db, &project_root, scope.clone(), local_node, id).unwrap();

        let target = resolve();
        let mut temporary = tempfile::NamedTempFile::new_in(root).unwrap();
        write_selected_file(&source, &mut temporary, None).unwrap();
        target
            .install(&db, &project_root, local_node, temporary)
            .unwrap();
        let path = db
            .lock()
            .unwrap()
            .wiki_asset_path(&wiki_root, "large.bin", &scope.user_id, None)
            .unwrap();
        assert_eq!(fs::metadata(&path).unwrap().len(), size);
        assert_eq!(crate::network::sha256_file(&path).unwrap(), expected_hash);
        fs::remove_file(&path).unwrap();

        let cache = CacheRestore::new(resolve(), root, size).unwrap();
        let base64 = base64::engine::general_purpose::STANDARD;
        let encoded_chunk = base64.encode(&chunk);
        for index in 0..chunk_count {
            cache
                .append((index * chunk.len()) as u64, &encoded_chunk)
                .unwrap();
        }
        assert!(!path.exists());
        cache
            .append((chunk_count * chunk.len()) as u64, &base64.encode(tail))
            .unwrap();
        let (target, temporary) = cache.finish(&scope, id).unwrap();
        target
            .install(&db, &project_root, local_node, temporary)
            .unwrap();
        assert_eq!(fs::metadata(&path).unwrap().len(), size);
        assert_eq!(crate::network::sha256_file(&path).unwrap(), expected_hash);
    }

    #[test]
    fn an_incomplete_or_stale_cache_restore_never_installs_a_file() {
        let directory = tempfile::tempdir().unwrap();
        let root = directory.path();
        let project_root = root.join("projects");
        let db = Mutex::new(Database::open(Path::new(":memory:")).unwrap());
        let scope = db.lock().unwrap().workspace_context().unwrap();
        db.lock().unwrap().write_wiki_page(
            &json!({ "id": "doc", "title": "Document", "content": "[Attachment](assets/missing.bin)" }),
            None,
            &scope.user_id,
        ).unwrap();

        let id = "wiki:missing.bin";
        let local_node = "user@device";
        let resolve =
            || RestoreTarget::resolve(&db, &project_root, scope.clone(), local_node, id).unwrap();
        let target = resolve();
        let path = target.original.path.clone();
        let cache = CacheRestore::new(target, root, 2).unwrap();
        assert_eq!(
            cache.append(1, "YQ==").unwrap_err(),
            "ATTACHMENT_CACHE_UNAVAILABLE"
        );
        cache.append(0, "YQ==").unwrap();
        assert_eq!(
            cache.finish(&scope, id).err().as_deref(),
            Some("ATTACHMENT_CACHE_UNAVAILABLE")
        );
        assert!(!path.exists());

        let cache = CacheRestore::new(resolve(), root, 2).unwrap();
        cache.append(0, "YWI=").unwrap();
        let (target, temporary) = cache.finish(&scope, id).unwrap();
        db.lock()
            .unwrap()
            .save_local_setting("workspaceRevision", "2")
            .unwrap();
        assert!(target
            .install(&db, &project_root, local_node, temporary)
            .is_err());
        assert!(!path.exists());
    }

    #[test]
    fn project_scan_distinguishes_devices_and_validates_replacement() {
        let directory = tempfile::tempdir().unwrap();
        let project_root = directory.path().join("projects");
        let db = Database::open(Path::new(":memory:")).unwrap();
        let scope = db.workspace_context().unwrap();
        let project = db
            .create_project(json!({ "name": "Example" }), &scope.user_id)
            .unwrap();
        let mut file = ProjectFileRecord {
            workspace_id: Some(scope.workspace_id.clone()),
            id: String::new(),
            project_id: project.id.clone(),
            name: "note.txt".into(),
            relative_path: "note.txt".into(),
            size_bytes: 3,
            mime_type: "text/plain".into(),
            sha256: "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad".into(),
            source_node_id: String::new(),
            source_address: "127.0.0.1".into(),
            source_http_port: 0,
            uploaded_by: scope.user_id.clone(),
            uploaded_at: chrono::Utc::now().to_rfc3339(),
            is_local: false,
            http_url: None,
        };
        for (index, source) in [
            "previous-user@this-device",
            "other-user@other-device",
            "user@this-device",
        ]
        .into_iter()
        .enumerate()
        {
            file.id = format!("pf-{index:032x}");
            file.source_node_id = source.into();
            db.insert_project_file(&file, false).unwrap();
        }
        let local_path = scoped_file_path(
            &project_root,
            &scope.workspace_id,
            &file.project_id,
            &file.id,
        );
        fs::create_dir_all(local_path.parent().unwrap()).unwrap();
        fs::write(&local_path, b"abc").unwrap();
        let orphan_path = local_path.with_file_name(format!("pf-{:032x}", 3));
        fs::write(&orphan_path, b"obsolete").unwrap();

        let result = resources(&db, &project_root, &scope, "user@this-device", &[]).unwrap();
        assert_eq!(result.len(), 3);
        assert!(result
            .iter()
            .any(|item| item.path == orphan_path
                && item.entry.status == ResourceStatus::Unreferenced));
        assert!(result
            .iter()
            .any(|item| item.entry.status == ResourceStatus::Remote
                && item.path.ends_with(format!("pf-{:032x}", 1))));
        assert!(result
            .iter()
            .any(|item| item.entry.status == ResourceStatus::Missing
                && item.path.ends_with(format!("pf-{:032x}", 0))));
        assert!(!result.iter().any(|item| item.path == local_path));

        let mut stage = tempfile::NamedTempFile::new_in(directory.path()).unwrap();
        let bad = directory.path().join("bad.txt");
        fs::write(&bad, b"bad").unwrap();
        assert_eq!(
            write_selected_file(&bad, &mut stage, Some(&file)).unwrap_err(),
            "ATTACHMENT_FILE_MISMATCH"
        );
        fs::write(&bad, b"too long").unwrap();
        assert_eq!(
            write_selected_file(&bad, &mut stage, Some(&file)).unwrap_err(),
            "ATTACHMENT_FILE_MISMATCH"
        );
        assert_eq!(
            write_selected_file(directory.path(), &mut stage, None).unwrap_err(),
            "ATTACHMENT_FILE_UNAVAILABLE"
        );
        let mut stage = tempfile::NamedTempFile::new_in(directory.path()).unwrap();
        write_selected_file(&local_path, &mut stage, Some(&file)).unwrap();
        assert_eq!(fs::read(stage.path()).unwrap(), b"abc");
    }
}
