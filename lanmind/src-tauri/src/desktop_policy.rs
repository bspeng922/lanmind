//! Native file selection grants and the desktop window command policy.
use crate::{AppState, WorkspaceContext};
use std::{
    path::Path,
    sync::Mutex,
    time::{Duration, Instant},
};
use tauri::{Manager, WebviewWindow};
use tauri_plugin_dialog::DialogExt;

pub(crate) fn allowed(label: &str, command: &str, locked: bool) -> bool {
    if matches!(
        command,
        "get_platform"
            | "get_locale_settings"
            | "get_feature_modules"
            | "get_app_lock_status"
            | "reveal_main_window"
    ) {
        return true;
    }
    if locked {
        return matches!(
            (label, command),
            (
                "main",
                "main_window_ready" | "unlock_app" | "get_close_button_behavior" | "lock_app"
            ) | ("quick-add", "quick_add_window_ready")
                | ("chat-screenshot", "cancel_screenshot")
                | ("tray-unread", "hide_tray_unread_popup")
                | (
                    "optical-transfer",
                    "optical_source_close" | "optical_output_abort"
                )
        );
    }
    if label == "main" {
        return !command.starts_with("optical_");
    }
    if crate::plugins::runtime_window(label) {
        return matches!(command, "plugin_bridge" | "plugin_window_control");
    }
    if matches!(command, "record_app_activity" | "get_workspace_context") {
        return true;
    }
    if matches!(label, "quick-add" | "desktop-calendar")
        && matches!(
            command,
            "get_bootstrap"
                | "get_users"
                | "get_projects"
                | "get_states"
                | "create_task"
                | "quick_parse_task"
                | "open_task_form"
                | "open_task_list"
        )
    {
        return true;
    }
    match label {
        "desktop-calendar" => {
            command.contains("desktop_calendar") || matches!(command, "get_tasks" | "update_task")
        }
        "quick-add" => matches!(
            command,
            "get_quick_add_position"
                | "set_quick_add_position"
                | "quick_add_window_ready"
                | "create_tasks"
        ),
        "notification" => matches!(
            command,
            "notification_window_ready"
                | "get_pending_notifications"
                | "reveal_notification_window"
                | "resize_notification_window"
                | "respond_plugin_notification"
                | "chat_plugin_invite_available"
        ),
        "chat-screenshot" => matches!(
            command,
            "screenshot_ready" | "get_screenshot_frame" | "finish_screenshot" | "cancel_screenshot"
        ),
        "tray-unread" => matches!(
            command,
            "open_tray_unread_conversation"
                | "hide_tray_unread_popup"
                | "keep_tray_unread_popup_open"
        ),
        "optical-transfer" => {
            command.starts_with("optical_")
                || matches!(command, "select_native_path" | "show_item_in_folder")
        }
        _ => false,
    }
}

struct Grant {
    purpose: String,
    path: String,
    scope: WorkspaceContext,
    revision: u64,
    issued: Instant,
}
#[derive(Default)]
pub(crate) struct Selections(Mutex<Vec<Grant>>);

#[derive(serde::Deserialize)]
struct Filter {
    name: String,
    extensions: Vec<String>,
}
#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Options {
    title: Option<String>,
    default_path: Option<String>,
    filters: Option<Vec<Filter>>,
    directory: Option<bool>,
}

pub(crate) fn revision(state: &AppState, scope: &WorkspaceContext) -> Result<u64, String> {
    let status = state.app_lock.status()?;
    if status.locked {
        return Err("APP_LOCKED".into());
    }
    if state
        .db
        .lock()
        .map_err(|_| "STORAGE_UNAVAILABLE")?
        .workspace_context()?
        != *scope
    {
        return Err("WORKSPACE_CHANGED".into());
    }
    Ok(status.revision)
}

pub(crate) fn check_path(path: &Path) -> Result<(), String> {
    if !path.is_absolute() {
        return Err("Invalid file selection".into());
    }
    match path.symlink_metadata() {
        Ok(meta) => {
            #[cfg(windows)]
            {
                use std::os::windows::fs::MetadataExt;
                if meta.file_attributes() & 0x400 != 0 {
                    return Err("Reparse points are not supported".into());
                }
            }
            if !meta.is_file() && !meta.is_dir() {
                return Err("Expected a regular file or directory".into());
            }
        }
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => (),
        Err(e) => return Err(e.to_string()),
    }
    Ok(())
}

#[tauri::command]
pub(crate) async fn select_native_path(
    window: WebviewWindow,
    workspace_context: WorkspaceContext,
    purpose: String,
    options: Options,
) -> Result<Vec<String>, String> {
    let required_window = if purpose.starts_with("optical_") {
        "optical-transfer"
    } else {
        "main"
    };
    if window.label() != required_window {
        return Err("WINDOW_DENIED".into());
    }
    let state = window.state::<AppState>();
    let before = revision(&state, &workspace_context)?;
    let parent = window.clone();
    let kind = purpose.clone();
    let paths = tauri::async_runtime::spawn_blocking(move || {
        let mut dialog = parent.dialog().file().set_parent(&parent);
        if let Some(title) = options.title {
            dialog = dialog.set_title(title);
        }
        if let Some(name) = options.default_path {
            dialog = dialog.set_file_name(crate::file_server::sanitize_filename(
                name.rsplit(['/', '\\']).next().unwrap_or("file"),
            ));
        }
        for filter in options.filters.unwrap_or_default() {
            let extensions = filter
                .extensions
                .iter()
                .map(String::as_str)
                .collect::<Vec<_>>();
            dialog = dialog.add_filter(filter.name, &extensions);
        }
        let selected = match kind.as_str() {
            "upload_project_files_from_paths" if options.directory == Some(true) => {
                dialog.blocking_pick_folder().map(|p| vec![p])
            }
            "upload_project_files_from_paths" => dialog.blocking_pick_files(),
            "register_file_for_transfer" | "inspect_task_import" | "optical_source_open" => {
                dialog.blocking_pick_file().map(|p| vec![p])
            }
            "save_text_file"
            | "save_binary_export"
            | "optical_output_begin"
            | "save_file_to_path"
            | "download_project_file_to"
            | "download_file_from_peer"
            | "export_tasks"
            | "save_task_export" => dialog.blocking_save_file().map(|p| vec![p]),
            _ => return Err("Invalid file purpose".to_string()),
        };
        selected
            .unwrap_or_default()
            .into_iter()
            .map(|p| {
                let path = p.into_path().map_err(|e| e.to_string())?;
                check_path(&path)?;
                path.into_os_string()
                    .into_string()
                    .map_err(|_| "Invalid filename".to_string())
            })
            .collect::<Result<Vec<_>, String>>()
    })
    .await
    .map_err(|e| e.to_string())??;
    if before != revision(&state, &workspace_context)? {
        return Err("APP_LOCKED".into());
    }
    let mut grants = state
        .selections
        .0
        .lock()
        .map_err(|_| "STORAGE_UNAVAILABLE")?;
    grants.retain(|g| {
        g.issued.elapsed() < Duration::from_secs(600)
            && g.revision == before
            && g.scope == workspace_context
    });
    if paths.len() + grants.len() > 10000 {
        return Err("Too many files".into());
    }
    for path in &paths {
        grants.push(Grant {
            path: path.clone(),
            purpose: purpose.clone(),
            scope: workspace_context.clone(),
            revision: before,
            issued: Instant::now(),
        });
    }
    Ok(paths)
}

pub(crate) fn consume(
    state: &AppState,
    scope: &WorkspaceContext,
    purpose: &str,
    path: &str,
) -> Result<(), String> {
    let current = revision(state, scope)?;
    let mut grants = state
        .selections
        .0
        .lock()
        .map_err(|_| "STORAGE_UNAVAILABLE")?;
    let index = grants
        .iter()
        .position(|g| {
            g.purpose == purpose
                && g.path == path
                && g.scope == *scope
                && g.revision == current
                && g.issued.elapsed() < Duration::from_secs(600)
        })
        .ok_or("Please select the file again")?;
    check_path(Path::new(path))?;
    if purpose == "inspect_task_import" {
        grants[index].purpose = "import_tasks".into();
    } else {
        grants.swap_remove(index);
    }
    Ok(())
}

// Keep binary exports out of JSON and use the same single-use permission as
// text exports. A failed write leaves the previous destination intact.
#[tauri::command(async)]
pub(crate) fn save_binary_export(
    state: tauri::State<'_, AppState>,
    request: tauri::ipc::Request<'_>,
) -> Result<(), String> {
    let header = |name: &str| -> Result<String, String> {
        let raw = request
            .headers()
            .get(name)
            .and_then(|h| h.to_str().ok())
            .ok_or("Invalid export header")?;
        percent_encoding::percent_decode_str(raw)
            .decode_utf8()
            .map(|s| s.into_owned())
            .map_err(|e| e.to_string())
    };
    let path = header("x-lanmind-path")?;
    let context: WorkspaceContext =
        serde_json::from_str(&header("x-lanmind-workspace")?).map_err(|e| e.to_string())?;
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err("Expected binary data".into());
    };
    let before = revision(&state, &context)?;
    consume(&state, &context, "save_binary_export", &path)?;
    publish_export(&state, &context, before, Path::new(&path), bytes)
}

pub(crate) fn publish_export(
    state: &AppState,
    context: &WorkspaceContext,
    before: u64,
    path: &Path,
    bytes: &[u8],
) -> Result<(), String> {
    use std::io::Write;
    let mut staged = tempfile::NamedTempFile::new_in(path.parent().ok_or("Invalid export path")?)
        .map_err(|e| e.to_string())?;
    staged.write_all(bytes).map_err(|e| e.to_string())?;
    staged.as_file().sync_all().map_err(|e| e.to_string())?;
    if before != revision(state, context)? {
        return Err("APP_LOCKED".into());
    }
    check_path(path)?;
    staged.persist(path).map_err(|e| e.to_string())?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn window_and_lock_policy() {
        assert!(allowed("main", "unlock_app", true));
        assert!(allowed("quick-add", "create_tasks", false));
        assert!(allowed("chat-screenshot", "finish_screenshot", false));
        assert!(!allowed("notification", "save_text_file", false));
        assert!(!allowed("desktop-calendar", "update_web_config", false));
        for cmd in [
            "get_tasks",
            "save_workspace_data",
            "clear_local_data",
            "select_native_path",
            "check_app_update",
            "install_app_update",
            "get_bootstrap",
        ] {
            assert!(!allowed("main", cmd, true));
        }
    }
}
