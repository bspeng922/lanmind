use crate::db::Database;
use crate::models::{Task, TaskDataArchive};
use crate::workspace_scope::WorkspaceContext;
use crate::AppState;
use chrono::Utc;
use rusqlite::{params, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::collections::BTreeSet;
use tauri::{AppHandle, State};
use uuid::Uuid;

const EXPORT_HISTORY: &str = "taskExportHistory";
const EXPORT_HISTORY_LIMIT: usize = 50;

#[derive(Clone, Copy, Deserialize, Serialize)]
#[serde(rename_all = "UPPERCASE")]
pub(crate) enum TaskFileFormat {
    Csv,
    Json,
    Archive,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct BatchImportError {
    message: String,
    row: Option<usize>,
}

impl From<String> for BatchImportError {
    fn from(message: String) -> Self {
        Self { message, row: None }
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct BatchImportResult {
    created_count: usize,
    #[serde(skip)]
    replayed: bool,
}

#[derive(Deserialize, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub(crate) enum ExportScope {
    All,
    Personal,
    Project { id: String },
    Projects { ids: BTreeSet<String> },
}

impl ExportScope {
    fn matches_project(&self, project_id: Option<&str>) -> bool {
        match self {
            Self::All => true,
            Self::Personal => project_id.is_none(),
            Self::Project { id } => project_id == Some(id.as_str()),
            Self::Projects { ids } => project_id.is_some_and(|id| ids.contains(id)),
        }
    }

    pub(crate) fn project_name(
        &self,
        db: &Database,
        user_id: &str,
    ) -> Result<Option<String>, String> {
        let expected = match self {
            Self::All | Self::Personal => return Ok(None),
            Self::Project { .. } => 1,
            Self::Projects { ids } => ids.len(),
        };
        if expected == 0 {
            return Err("请至少选择一个项目。".into());
        }
        let names: Vec<_> = db
            .projects(Some(user_id))?
            .into_iter()
            .filter(|project| self.matches_project(Some(&project.id)))
            .map(|project| project.name)
            .collect();
        if names.len() != expected {
            return Err("项目不存在或没有访问权限".into());
        }
        Ok(Some(names.join(", ")))
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ArchiveExportFilter {
    pub scope: ExportScope,
    assignee_id: Option<String>,
    priority: Option<String>,
    completed: Option<bool>,
}

impl ArchiveExportFilter {
    pub(crate) fn matches(&self, task: &Task) -> bool {
        self.scope.matches_project(task.project_id.as_deref())
            && self
                .assignee_id
                .as_ref()
                .is_none_or(|id| &task.assignee_id == id)
            && self
                .priority
                .as_ref()
                .is_none_or(|priority| &task.priority == priority)
            && self.completed.is_none_or(|completed| {
                completed
                    == (task.status == "completed"
                        || task.state_group.as_deref() == Some("completed"))
            })
    }
}

pub(crate) fn parse_task_archive(text: &str) -> Result<TaskDataArchive, serde_json::Error> {
    serde_json::from_str(text.trim_start_matches('\u{feff}'))
}

pub(crate) fn inspect_task_import_file(path: &std::path::Path) -> Result<Value, String> {
    if !path.is_file() {
        return Err("请选择任务数据文件".into());
    }
    let text = std::fs::read_to_string(path).map_err(|error| error.to_string())?;
    if path
        .extension()
        .and_then(|extension| extension.to_str())
        .is_some_and(|extension| extension.eq_ignore_ascii_case("csv"))
    {
        return Ok(json!({ "format": "CSV", "text": text }));
    }
    let value: Value = serde_json::from_str(text.trim_start_matches('\u{feff}'))
        .map_err(|error| error.to_string())?;
    if ["format", "archiveFormat"]
        .iter()
        .any(|key| value[*key].as_str() == Some("lanmind-task-export"))
    {
        let archive: TaskDataArchive =
            serde_json::from_value(value).map_err(|error| error.to_string())?;
        if archive.version != 1 {
            return Err("不支持的任务数据文件格式或版本".into());
        }
        let digest = format!("{:x}", Sha256::digest(text.as_bytes()));
        return Ok(
            json!({ "format": "ARCHIVE", "taskCount": archive.tasks.len(), "digest": digest }),
        );
    }
    Ok(json!({ "format": "JSON", "text": text }))
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct TaskExportHistoryEntry {
    id: Uuid,
    exported_by: String,
    exported_on: String,
    scope: ExportScope,
    project_name: Option<String>,
    task_count: usize,
    format: TaskFileFormat,
}

impl Database {
    pub(crate) fn initialize_task_import_receipts(&self) -> Result<(), String> {
        self.conn
            .execute_batch(
                "CREATE TABLE IF NOT EXISTS task_import_receipts (
                    workspace_id TEXT NOT NULL,
                    user_id TEXT NOT NULL,
                    request_id TEXT NOT NULL,
                    fingerprint BLOB NOT NULL,
                    created_count INTEGER NOT NULL,
                    PRIMARY KEY(workspace_id,user_id,request_id)
                )",
            )
            .map_err(|error| error.to_string())
    }

    fn import_task_batch(
        &self,
        context: &WorkspaceContext,
        request_id: Uuid,
        project_id: Option<&str>,
        format: TaskFileFormat,
        rows: Vec<Value>,
    ) -> Result<BatchImportResult, BatchImportError> {
        if rows.is_empty() {
            return Err("TASK_IMPORT_EMPTY".to_owned().into());
        }
        let body =
            serde_json::to_vec(&(project_id, format, &rows)).map_err(|error| error.to_string())?;
        let fingerprint = Sha256::digest(body);
        let count = rows.len();
        let request_id = request_id.to_string();
        let mut failed_row = None;

        self.workspace_transaction("import_task_batch", || {
            let receipt = self
                .conn
                .query_row(
                    "SELECT fingerprint,created_count FROM task_import_receipts
                     WHERE workspace_id=? AND user_id=? AND request_id=?",
                    params![context.workspace_id, context.user_id, request_id],
                    |row| Ok((row.get::<_, Vec<u8>>(0)?, row.get::<_, usize>(1)?)),
                )
                .optional()
                .map_err(|error| error.to_string())?;
            if let Some((stored, created_count)) = receipt {
                if stored.as_slice() != &fingerprint[..] {
                    return Err("TASK_IMPORT_REQUEST_CONFLICT".into());
                }
                return Ok(BatchImportResult {
                    created_count,
                    replayed: true,
                });
            }

            for (index, row) in rows.into_iter().enumerate() {
                let result = (|| {
                    let mut fields = match row {
                        Value::Object(fields) => fields,
                        _ => return Err("TASK_IMPORT_INVALID_ROW".into()),
                    };
                    fields.retain(|key, _| {
                        matches!(
                            key.as_str(),
                            "title"
                                | "description"
                                | "priority"
                                | "status"
                                | "stateGroup"
                                | "dueDate"
                                | "subtasks"
                        )
                    });
                    fields.insert("projectId".into(), json!(project_id));
                    fields.insert("isShared".into(), json!(project_id.is_some()));
                    fields.insert("sharedWith".into(), json!([]));
                    fields.entry("subtasks").or_insert_with(|| json!([]));
                    fields.insert("tags".into(), json!(["Imported", format]));
                    self.create_task(Value::Object(fields), &context.user_id)
                })();
                if let Err(error) = result {
                    failed_row = Some(index + 1);
                    return Err(error);
                }
            }

            self.conn
                .execute(
                    "INSERT INTO task_import_receipts VALUES(?,?,?,?,?)",
                    params![
                        context.workspace_id,
                        context.user_id,
                        request_id,
                        &fingerprint[..],
                        count
                    ],
                )
                .map_err(|error| error.to_string())?;
            Ok(BatchImportResult {
                created_count: count,
                replayed: false,
            })
        })
        .map_err(|message| BatchImportError {
            message,
            row: failed_row,
        })
    }

    fn task_export_history(&self) -> Result<Vec<TaskExportHistoryEntry>, String> {
        self.read_private_data(EXPORT_HISTORY)?
            .map(serde_json::from_value)
            .transpose()
            .map(|entries| entries.unwrap_or_default())
            .map_err(|error| error.to_string())
    }

    fn record_task_export(
        &self,
        context: &WorkspaceContext,
        entry: TaskExportHistoryEntry,
    ) -> Result<Vec<TaskExportHistoryEntry>, String> {
        let mut entries = self.task_export_history()?;
        entries.truncate(EXPORT_HISTORY_LIMIT - 1);
        entries.insert(0, entry);
        let payload = serde_json::to_string(&entries).map_err(|error| error.to_string())?;
        self.conn
            .execute(
                "INSERT INTO workspace_private_data(workspace_id,user_id,feature,payload_json) VALUES(?,?,?,?)
                 ON CONFLICT(workspace_id,user_id,feature) DO UPDATE SET payload_json=excluded.payload_json",
                params![context.workspace_id, context.user_id, EXPORT_HISTORY, payload],
            )
            .map_err(|error| error.to_string())?;
        Ok(entries)
    }
}

#[tauri::command]
pub(crate) fn import_task_batch(
    app: AppHandle,
    state: State<AppState>,
    workspace_context: WorkspaceContext,
    request_id: String,
    project_id: Option<String>,
    format: TaskFileFormat,
    rows: Vec<Value>,
) -> Result<BatchImportResult, BatchImportError> {
    let request_id =
        Uuid::parse_str(&request_id).map_err(|_| "TASK_IMPORT_REQUEST_CONFLICT".to_owned())?;
    let db = state
        .db
        .lock()
        .map_err(|_| "STORAGE_UNAVAILABLE".to_owned())?;
    db.validate_workspace_context(&workspace_context)?;
    let result = db.import_task_batch(
        &workspace_context,
        request_id,
        project_id.as_deref(),
        format,
        rows,
    )?;
    drop(db);
    if !result.replayed {
        crate::emit_tasks_changed(&app, "imported", None);
    }
    Ok(result)
}

#[tauri::command]
pub(crate) fn list_task_export_history(
    state: State<AppState>,
    workspace_context: WorkspaceContext,
) -> Result<Vec<TaskExportHistoryEntry>, String> {
    crate::with_workspace_db(&state, &workspace_context, Database::task_export_history)
}

#[tauri::command]
pub(crate) fn save_task_export(
    state: State<AppState>,
    workspace_context: WorkspaceContext,
    path: String,
    content: String,
    scope: ExportScope,
    format: TaskFileFormat,
    task_count: usize,
) -> Result<Option<Vec<TaskExportHistoryEntry>>, String> {
    let (exported_by, project_name) = crate::with_workspace_db(&state, &workspace_context, |db| {
        let user = db
            .users()?
            .into_iter()
            .find(|user| user.id == workspace_context.user_id)
            .ok_or("STORAGE_UNAVAILABLE")?;
        let project_name = scope.project_name(db, &user.id)?;
        let exported_by = if user.nickname.is_empty() {
            user.username
        } else {
            user.nickname
        };
        Ok((exported_by, project_name))
    })?;
    let before = state.app_lock.status()?.revision;
    crate::desktop_policy::consume(&state, &workspace_context, "save_task_export", &path)?;
    crate::desktop_policy::publish_export(&state, &workspace_context, before, std::path::Path::new(&path), content.as_bytes())?;
    Ok(record_task_export(
        &state,
        &workspace_context,
        exported_by,
        scope,
        project_name,
        task_count,
        format,
    ))
}

pub(crate) fn record_task_export(
    state: &State<'_, AppState>,
    context: &WorkspaceContext,
    exported_by: String,
    scope: ExportScope,
    project_name: Option<String>,
    task_count: usize,
    format: TaskFileFormat,
) -> Option<Vec<TaskExportHistoryEntry>> {
    let entry = TaskExportHistoryEntry {
        id: Uuid::new_v4(),
        exported_by,
        exported_on: Utc::now().to_rfc3339(),
        scope,
        project_name,
        task_count,
        format,
    };
    crate::with_workspace_db(state, context, |db| db.record_task_export(context, entry)).ok()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::Path;

    fn row(title: &str) -> Value {
        json!({"title": title, "description": "batch task", "priority": "P3", "status": "todo"})
    }

    #[test]
    fn import_preview_detects_both_archive_markers_with_optional_bom() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("archive.json");
        for key in ["format", "archiveFormat"] {
            let mut archive = json!({ "version": 1, "tasks": [], "exportedAt": "2026-01-01T00:00:00Z", "exportedBy": "user" });
            archive[key] = json!("lanmind-task-export");
            let text = format!("\u{feff}{archive}");
            std::fs::write(&path, &text).unwrap();
            let preview = inspect_task_import_file(&path).unwrap();
            assert_eq!(preview["format"], "ARCHIVE");
            assert_eq!(preview["taskCount"], 0);
            assert_eq!(
                preview["digest"],
                format!("{:x}", Sha256::digest(text.as_bytes()))
            );
            assert_eq!(
                parse_task_archive(&text).unwrap().archive_format,
                "lanmind-task-export"
            );
        }
        std::fs::write(&path, r#"{"version":"2.0","tasks":[]}"#).unwrap();
        assert_eq!(inspect_task_import_file(&path).unwrap()["format"], "JSON");
        let csv = dir.path().join("tasks.CSV");
        std::fs::write(&csv, "Title\nExample").unwrap();
        assert_eq!(inspect_task_import_file(&csv).unwrap()["format"], "CSV");
    }

    #[test]
    fn batch_import_rolls_back_tasks_and_sync_log_at_the_failing_row() {
        let db = Database::open(Path::new(":memory:")).unwrap();
        let context = db.workspace_context().unwrap();
        let request = Uuid::new_v4();
        let before = db.sync_operations(0).unwrap();
        let count = db.tasks(None).unwrap().len();
        let error = db
            .import_task_batch(
                &context,
                request,
                None,
                TaskFileFormat::Csv,
                vec![row("valid"), Value::Null],
            )
            .unwrap_err();
        assert_eq!(error.row, Some(2));
        assert_eq!(db.tasks(None).unwrap().len(), count);
        let after = db.sync_operations(0).unwrap();
        assert_eq!((after.0.len(), after.1), (before.0.len(), before.1));
        let result = db
            .import_task_batch(
                &context,
                request,
                None,
                TaskFileFormat::Csv,
                vec![row("valid")],
            )
            .unwrap();
        assert!(!result.replayed);
        assert_eq!(db.tasks(None).unwrap().len(), count + 1);
    }

    #[test]
    fn thousand_row_import_replays_the_receipt_after_reopen() {
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join("import.sqlite");
        let db = Database::open(&path).unwrap();
        let context = db.workspace_context().unwrap();
        let request = Uuid::new_v4();
        let rows: Vec<_> = (0..1_000).map(|i| row(&format!("Task {i}"))).collect();
        let count = db.tasks(None).unwrap().len();
        let first = db
            .import_task_batch(&context, request, None, TaskFileFormat::Json, rows.clone())
            .unwrap();
        assert_eq!(first.created_count, 1_000);
        drop(db);
        let db = Database::open(&path).unwrap();
        let replay = db
            .import_task_batch(
                &db.workspace_context().unwrap(),
                request,
                None,
                TaskFileFormat::Json,
                rows,
            )
            .unwrap();
        assert!(replay.replayed);
        assert_eq!(replay.created_count, first.created_count);
        assert_eq!(db.tasks(None).unwrap().len(), count + first.created_count);
        let conflict = db
            .import_task_batch(
                &context,
                request,
                None,
                TaskFileFormat::Json,
                vec![row("different")],
            )
            .unwrap_err();
        assert_eq!(conflict.message, "TASK_IMPORT_REQUEST_CONFLICT");
    }

    #[test]
    fn archive_export_applies_project_selection_and_task_filters() {
        let db = Database::open(Path::new(":memory:")).unwrap();
        let user_id = db.workspace_context().unwrap().user_id;
        for (id, name) in [("first", "First"), ("second", "Second"), ("third", "Third")] {
            db.create_project(json!({ "id": id, "name": name }), &user_id)
                .unwrap();
        }
        let filter: ArchiveExportFilter = serde_json::from_value(json!({
            "scope": { "kind": "projects", "ids": ["second", "first", "second"] },
            "priority": "P2"
        }))
        .unwrap();
        let names = filter.scope.project_name(&db, &user_id).unwrap().unwrap();
        assert_eq!(
            names.split(", ").collect::<BTreeSet<_>>(),
            BTreeSet::from(["First", "Second"])
        );

        for (title, project_id, priority) in [
            ("First project task", Some("first"), "P2"),
            ("Second project task", Some("second"), "P2"),
            ("Unselected project task", Some("third"), "P2"),
            ("Personal task", None, "P2"),
            ("Low priority task", Some("second"), "P3"),
        ] {
            db.create_task(
                json!({
                    "title": title, "description": "", "status": "todo", "priority": priority,
                    "projectId": project_id, "isShared": project_id.is_some(),
                    "sharedWith": [], "subtasks": [], "tags": []
                }),
                &user_id,
            )
            .unwrap();
        }

        let mut archive = db.task_archive(&user_id).unwrap();
        archive.tasks.retain(|task| filter.matches(task));
        let titles: BTreeSet<_> = archive
            .tasks
            .iter()
            .map(|task| task.title.as_str())
            .collect();
        assert_eq!(
            titles,
            BTreeSet::from(["First project task", "Second project task"])
        );
    }

    #[test]
    fn export_rejects_empty_scopes_and_projects_in_other_workspaces() {
        let db = Database::open(Path::new(":memory:")).unwrap();
        let context = db.workspace_context().unwrap();
        let first = db
            .create_project(json!({"name": "First"}), &context.user_id)
            .unwrap();
        let other_workspace = db
            .create_workspace("Other", None, None, &context.user_id)
            .unwrap();
        db.switch_workspace(&other_workspace.id, &context.user_id)
            .unwrap();
        let outside = db
            .create_project(json!({"name": "Outside"}), &context.user_id)
            .unwrap();
        db.switch_workspace(&context.workspace_id, &context.user_id)
            .unwrap();

        let empty = ExportScope::Projects {
            ids: BTreeSet::new(),
        };
        assert_eq!(
            empty.project_name(&db, &context.user_id).unwrap_err(),
            "请至少选择一个项目。"
        );
        let mixed = ExportScope::Projects {
            ids: BTreeSet::from([first.id, outside.id]),
        };
        assert_eq!(
            mixed.project_name(&db, &context.user_id).unwrap_err(),
            "项目不存在或没有访问权限"
        );
    }

    #[test]
    fn export_history_keeps_metadata_for_the_latest_fifty_in_its_workspace() {
        let db = Database::open(Path::new(":memory:")).unwrap();
        let context = db.workspace_context().unwrap();
        for task_count in 0..55 {
            db.record_task_export(
                &context,
                TaskExportHistoryEntry {
                    id: Uuid::new_v4(),
                    exported_by: "Alice".into(),
                    exported_on: Utc::now().to_rfc3339(),
                    scope: match task_count {
                        54 => ExportScope::Projects {
                            ids: BTreeSet::from(["first".into(), "second".into()]),
                        },
                        53 => ExportScope::Project { id: "first".into() },
                        _ => ExportScope::Personal,
                    },
                    project_name: None,
                    task_count,
                    format: TaskFileFormat::Csv,
                },
            )
            .unwrap();
        }
        let history = db.task_export_history().unwrap();
        assert_eq!(history.len(), EXPORT_HISTORY_LIMIT);
        assert_eq!(history[0].task_count, 54);
        assert_eq!(
            serde_json::to_value(&history[0].scope).unwrap(),
            json!({"kind": "projects", "ids": ["first", "second"]})
        );
        assert_eq!(
            serde_json::to_value(&history[1].scope).unwrap(),
            json!({"kind": "project", "id": "first"})
        );
        assert_eq!(history[49].task_count, 5);
        let other = db
            .create_workspace("Other", None, None, &context.user_id)
            .unwrap();
        db.switch_workspace(&other.id, &context.user_id).unwrap();
        assert!(db.task_export_history().unwrap().is_empty());
        db.switch_workspace(&context.workspace_id, &context.user_id)
            .unwrap();
        assert_eq!(db.task_export_history().unwrap()[0].id, history[0].id);
        let mut peer = db
            .users()
            .unwrap()
            .into_iter()
            .find(|user| user.id == context.user_id)
            .unwrap();
        peer.id = "export-reader".into();
        peer.username = peer.id.clone();
        db.upsert_user(&peer).unwrap();
        db.set_current_user(&peer.id).unwrap();
        assert!(db.task_export_history().unwrap().is_empty());
    }
}
