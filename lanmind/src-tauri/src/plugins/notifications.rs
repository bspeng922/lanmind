use super::{fail, valid_notification_text, Installed, InviteText, Result, Runtime};
use crate::{network::plugin_sessions, workspace_scope::WorkspaceContext, AppState};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{collections::VecDeque, sync::Mutex};
use tauri::{AppHandle, Emitter, Manager};
use uuid::Uuid;

const MAX_NOTICES: usize = 32;
const MAX_LOCAL_NOTICES: usize = 3;

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct Button {
    id: String,
    label: String,
    #[serde(default)]
    open_plugin: bool,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct Content {
    title: String,
    body: String,
    #[serde(default)]
    actions: Vec<Button>,
}

impl Content {
    fn validate(&self) -> Result<()> {
        let mut ids = std::collections::HashSet::new();
        if !valid_notification_text(&self.title, 80)
            || !valid_notification_text(&self.body, 280)
            || self.actions.len() > 2
            || self.actions.iter().any(|action| {
                action.id.is_empty()
                    || action.id.len() > 32
                    || !ids.insert(&action.id)
                    || !action
                        .id
                        .bytes()
                        .all(|byte| byte.is_ascii_alphanumeric() || b"_-".contains(&byte))
                    || !valid_notification_text(&action.label, 24)
            })
        {
            return Err(fail("ARGUMENTS"));
        }
        Ok(())
    }
}

impl From<&InviteText> for Content {
    fn from(text: &InviteText) -> Self {
        Self {
            title: text.title.clone(),
            body: text.body.clone(),
            actions: vec![
                Button {
                    id: "decline".into(),
                    label: text.decline_label.clone(),
                    open_plugin: false,
                },
                Button {
                    id: "accept".into(),
                    label: text.accept_label.clone(),
                    open_plugin: true,
                },
            ],
        }
    }
}

#[derive(Clone)]
struct Notice {
    id: Uuid,
    content: Content,
    plugin_key: String,
    plugin_sha256: String,
    source: String,
    scope: WorkspaceContext,
    created_at: chrono::DateTime<chrono::Utc>,
    expires_at: i64,
    sender: Option<(String, String)>,
    busy: bool,
}

impl Notice {
    fn active(&self, scope: &WorkspaceContext) -> bool {
        &self.scope == scope && self.expires_at > chrono::Utc::now().timestamp_millis()
    }

    fn payload(&self) -> Value {
        json!({
            "id": self.id, "kind": "plugin", "source": self.source,
            "sender": self.sender.as_ref().map(|(_, name)| name),
            "title": self.content.title, "body": self.content.body, "actions": self.content.actions,
            "createdAt": self.created_at.to_rfc3339(), "expiresAt": self.expires_at,
            "workspaceId": self.scope.workspace_id, "workspaceRevision": self.scope.revision,
        })
    }
}

struct Action {
    scope: WorkspaceContext,
    plugin_key: String,
    plugin_sha256: String,
    notification_id: Uuid,
    action_id: String,
}

#[derive(Default)]
pub(super) struct Center {
    notices: Mutex<VecDeque<Notice>>,
    actions: Mutex<VecDeque<Action>>,
}

impl Center {
    fn show(&self, app: &AppHandle, notice: Notice) -> Result<()> {
        let value = notice.payload();
        let id = notice.id;
        let mut notices = self.notices.lock().map_err(|_| fail("STATE"))?;
        notices.retain(|item| item.active(&notice.scope));
        if notices.len() >= MAX_NOTICES
            || (notice.sender.is_none()
                && notices
                    .iter()
                    .filter(|item| item.sender.is_none() && item.plugin_key == notice.plugin_key)
                    .count()
                    >= MAX_LOCAL_NOTICES)
        {
            return Err(fail("BUSY"));
        }
        notices.push_back(notice);
        drop(notices);
        if let Err(error) = crate::present_notification_window(app, &value) {
            self.close(app, id);
            return Err(error);
        }
        Ok(())
    }

    fn close(&self, app: &AppHandle, id: Uuid) {
        if let Ok(mut notices) = self.notices.lock() {
            notices.retain(|item| item.id != id);
        }
        let _ = app.emit_to("notification", "notification://dismiss-by-id", id);
    }

    fn take_actions(&self, plugin: &Installed, scope: &WorkspaceContext) -> Result<Value> {
        let mut actions = self.actions.lock().map_err(|_| fail("STATE"))?;
        let mut result = Vec::new();
        actions.retain(|action| {
            if &action.scope != scope {
                return false;
            }
            if action.plugin_key != plugin.plugin_key {
                return true;
            }
            if action.plugin_sha256 == plugin.sha256 {
                result.push(
                    json!({"notificationId": action.notification_id, "actionId": action.action_id}),
                );
            }
            false
        });
        Ok(json!(result))
    }
}

pub(crate) fn pending(app: &AppHandle, scope: &WorkspaceContext) -> Vec<Value> {
    app.try_state::<AppState>()
        .and_then(|state| {
            state
                .file_server
                .plugins
                .notifications
                .notices
                .lock()
                .ok()
                .map(|mut notices| {
                    notices.retain(|item| item.active(scope));
                    notices.iter().map(Notice::payload).collect()
                })
        })
        .unwrap_or_default()
}

pub(crate) fn is_active(app: &AppHandle, id: &str, scope: &WorkspaceContext) -> bool {
    Uuid::parse_str(id).is_ok_and(|id| {
        app.try_state::<AppState>().is_some_and(|state| {
            state
                .file_server
                .plugins
                .notifications
                .notices
                .lock()
                .is_ok_and(|notices| {
                    notices
                        .iter()
                        .any(|item| item.id == id && item.active(scope))
                })
        })
    })
}

pub(crate) fn show_invite(
    app: &AppHandle,
    plugin: &Installed,
    scope: &WorkspaceContext,
    id: Uuid,
    sender_id: String,
    sender_name: String,
    expires_at: i64,
) -> Result<()> {
    let state = app.state::<AppState>();
    let locale = crate::i18n::app_locale(app);
    let content = plugin
        .manifest
        .invitation(&locale)
        .ok_or_else(|| fail("ARGUMENTS"))?
        .into();
    state.file_server.plugins.notifications.show(
        app,
        Notice {
            id,
            content,
            source: plugin.manifest.name(&locale),
            plugin_key: plugin.plugin_key.clone(),
            plugin_sha256: plugin.sha256.clone(),
            scope: scope.clone(),
            created_at: chrono::Utc::now(),
            expires_at,
            sender: Some((sender_id, sender_name)),
            busy: false,
        },
    )
}

pub(crate) fn close_invite(app: &AppHandle, id: Uuid) {
    app.state::<AppState>()
        .file_server
        .plugins
        .notifications
        .close(app, id);
}

pub(super) fn invoke(
    runtime: &Runtime,
    app: &AppHandle,
    plugin: &Installed,
    scope: &WorkspaceContext,
    locale: &str,
    method: &str,
    payload: Value,
) -> Result<Value> {
    let center = &runtime.notifications;
    match method {
        "notifications.show" => {
            let content: Content =
                serde_json::from_value(payload).map_err(|_| fail("ARGUMENTS"))?;
            content.validate()?;
            let id = Uuid::new_v4();
            let created_at = chrono::Utc::now();
            center.show(
                app,
                Notice {
                    id,
                    expires_at: created_at.timestamp_millis() + 120_000,
                    created_at,
                    content,
                    plugin_key: plugin.plugin_key.clone(),
                    plugin_sha256: plugin.sha256.clone(),
                    source: plugin.manifest.name(locale),
                    scope: scope.clone(),
                    sender: None,
                    busy: false,
                },
            )?;
            Ok(json!(id))
        }
        "notifications.dismiss" => {
            let id: Uuid =
                serde_json::from_value(payload["id"].clone()).map_err(|_| fail("ARGUMENTS"))?;
            let mut notices = center.notices.lock().map_err(|_| fail("STATE"))?;
            let count = notices.len();
            notices.retain(|item| {
                !(item.id == id
                    && item.sender.is_none()
                    && &item.scope == scope
                    && item.plugin_key == plugin.plugin_key
                    && item.plugin_sha256 == plugin.sha256)
            });
            let removed = notices.len() != count;
            drop(notices);
            if removed {
                let _ = app.emit_to("notification", "notification://dismiss-by-id", id);
            }
            Ok(json!(removed))
        }
        "notifications.takeActions" => center.take_actions(plugin, scope),
        _ => Err(fail("METHOD")),
    }
}

#[tauri::command]
pub(crate) async fn respond_plugin_notification(
    app: AppHandle,
    window: tauri::WebviewWindow,
    workspace_context: WorkspaceContext,
    id: Uuid,
    action_id: Option<String>,
    message_id: Option<String>,
) -> Result<()> {
    let from_chat = window.label() == "main";
    if !from_chat && window.label() != "notification" {
        return Err(fail("WINDOW"));
    }
    tauri::async_runtime::spawn_blocking(move || {
        if crate::app_interface_locked(&app) {
            return Err("APP_LOCKED".into());
        }
        let state = app.state::<AppState>();
        let runtime = &state.file_server.plugins;
        let center = &runtime.notifications;
        let (notice, action) = {
            let mut notices = center.notices.lock().map_err(|_| fail("STATE"))?;
            let notice = notices
                .iter_mut()
                .find(|notice| notice.id == id && notice.active(&workspace_context))
                .ok_or_else(|| fail("NOTIFICATION_STALE"))?;
            if from_chat && (notice.sender.is_none() || action_id.as_deref() != Some("accept")) {
                return Err(fail("ARGUMENTS"));
            }
            if notice.busy {
                return Err(fail("BUSY"));
            }
            let action_id = action_id
                .as_deref()
                .or(notice.sender.as_ref().map(|_| "decline"));
            let action = action_id
                .map(|id| {
                    notice
                        .content
                        .actions
                        .iter()
                        .find(|item| item.id == id)
                        .cloned()
                        .ok_or_else(|| fail("ARGUMENTS"))
                })
                .transpose()?;
            notice.busy = true;
            (notice.clone(), action)
        };
        let result = (|| {
            {
                let db = state.db.lock().map_err(|_| fail("STORAGE"))?;
                db.validate_workspace_context(&workspace_context)?;
                if from_chat {
                    let (sender, _) = notice.sender.as_ref().ok_or_else(|| fail("ARGUMENTS"))?;
                    super::invite_messages::verify_recipient(
                        &db,
                        &workspace_context,
                        sender,
                        id,
                        message_id.as_deref().ok_or_else(|| fail("ARGUMENTS"))?,
                    )?;
                }
                let plugin = db
                    .installed_plugin(&notice.plugin_key)
                    .map_err(|_| fail("NOTIFICATION_STALE"))?;
                if !plugin.enabled || !plugin.available || plugin.sha256 != notice.plugin_sha256 {
                    return Err(fail("NOTIFICATION_STALE"));
                }
                if notice.sender.is_none()
                    && action.is_some()
                    && !db
                        .plugin_grants(&plugin.plugin_key, &workspace_context)?
                        .iter()
                        .any(|grant| grant == "notifications")
                {
                    return Err(fail("NOTIFICATION_STALE"));
                }
            }
            if let Some(action) = &action {
                if notice.sender.is_some() {
                    plugin_sessions::respond(
                        &app,
                        &workspace_context,
                        &notice.plugin_key,
                        id,
                        action.id == "accept",
                    )?;
                } else {
                    let mut actions = center.actions.lock().map_err(|_| fail("STATE"))?;
                    if actions.len() >= MAX_NOTICES {
                        actions.pop_front();
                    }
                    actions.push_back(Action {
                        scope: workspace_context.clone(),
                        plugin_key: notice.plugin_key.clone(),
                        plugin_sha256: notice.plugin_sha256,
                        notification_id: id,
                        action_id: action.id.clone(),
                    });
                }
                runtime.activate(
                    &app,
                    &notice.plugin_key,
                    &workspace_context,
                    action.open_plugin,
                    if notice.sender.is_some() {
                        "lanmind:lan-session"
                    } else {
                        "lanmind:notification-action"
                    },
                );
            }
            Ok(())
        })();
        if result.is_ok()
            || result
                .as_ref()
                .is_err_and(|error| error == "PLUGIN_NOTIFICATION_STALE")
        {
            center.close(&app, id);
        } else if let Ok(mut notices) = center.notices.lock() {
            if let Some(notice) = notices.iter_mut().find(|item| item.id == id) {
                notice.busy = false;
            }
        }
        result
    })
    .await
    .map_err(|_| fail("STATE"))?
}
