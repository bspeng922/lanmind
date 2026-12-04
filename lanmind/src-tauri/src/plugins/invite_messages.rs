//! A plugin invitation may also appear as a private message in the shared workspace.
use super::{fail, Installed, Result};
use crate::{
    db::Database,
    models::{ChatMessage, PeerInfo},
    workspace_scope::WorkspaceContext,
    AppState,
};
use serde_json::{json, Value};
use tauri::{AppHandle, Emitter, Manager};
use uuid::Uuid;

fn message_id(id: Uuid) -> String {
    format!("plugin-invite-{id}")
}

pub(crate) fn send(
    app: &AppHandle,
    scope: &WorkspaceContext,
    plugin: &Installed,
    peer: &PeerInfo,
    id: Uuid,
) {
    if peer.workspace_id != scope.workspace_id
        || peer.user_id == scope.user_id
        || !plugin
            .manifest
            .lan_session
            .as_ref()
            .is_some_and(|session| session.send_chat_message)
        || crate::app_interface_locked(app)
    {
        return;
    }
    let locale = crate::i18n::app_locale(app);
    let Some(text) = plugin.manifest.invitation(&locale) else {
        return;
    };
    let label = text.accept_label.replace(['\r', '\n', '\t'], " ");
    let state = app.state::<AppState>();
    let saved = (|| {
        let db = state.db.lock().map_err(|_| fail("STORAGE"))?;
        db.validate_workspace_context(scope)?;
        db.require_feature("chat")?;
        db.require_workspace_member(&scope.user_id)?;
        db.require_workspace_member(&peer.user_id)?;
        let user = db
            .users()?
            .into_iter()
            .find(|user| user.id == scope.user_id)
            .ok_or_else(|| fail("SESSION"))?;
        let content = format!(
            "{}\n{}\n{}\nlanmind://plugin-invite/{id}",
            text.title, text.body, label
        );
        db.workspace_transaction("plugin_invite_message", || {
            db.save_chat_message(json!({
                "id": message_id(id), "senderId": user.id, "senderName": user.nickname,
                "senderAvatar": user.avatar, "receiverId": peer.user_id, "type": "text",
                "content": content, "readBy": [user.id],
            }))
        })
    })();
    if let Ok(message) = saved {
        let mut value = serde_json::to_value(message).unwrap_or(Value::Null);
        value["workspaceRevision"] = json!(scope.revision);
        let _ = app.emit("chat://message", value);
    }
}

pub(super) fn verify_recipient(
    db: &Database,
    scope: &WorkspaceContext,
    sender: &str,
    id: Uuid,
    clicked_message: &str,
) -> Result<()> {
    db.require_feature("chat")?;
    let invalid = || fail("PERMISSION");
    if clicked_message != message_id(id) {
        return Err(invalid());
    }
    let raw: String = db.conn.query_row(
        "SELECT payload_json FROM chat_messages WHERE workspace_id=active_workspace_id() AND id=?",
        [clicked_message], |row| row.get(0),
    ).map_err(|_| invalid())?;
    let message: ChatMessage = serde_json::from_str(&raw).map_err(|_| invalid())?;
    if message.sender_id != sender
        || message.receiver_id.as_ref() != Some(&scope.user_id)
        || message.group_id.is_some()
        || message.message_type != "text"
        || !message
            .content
            .ends_with(&format!("\nlanmind://plugin-invite/{id}"))
    {
        return Err(invalid());
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::Path;

    #[test]
    fn plugin_invite_message_is_bound_to_its_sender_recipient_and_invitation() {
        let db = Database::open(Path::new(":memory:")).unwrap();
        let scope = db.workspace_context().unwrap();
        let id = Uuid::new_v4();
        let key = message_id(id);
        db.save_chat_message(json!({
            "id": key, "senderId": "peer", "senderName": "Peer", "receiverId": scope.user_id,
            "type": "text", "content": format!("Invitation\nJoin\nlanmind://plugin-invite/{id}"),
        }))
        .unwrap();
        assert!(verify_recipient(&db, &scope, "peer", id, &key).is_ok());
        assert!(verify_recipient(&db, &scope, "other-peer", id, &key).is_err());
        assert!(verify_recipient(&db, &scope, "peer", Uuid::new_v4(), &key).is_err());
        assert!(verify_recipient(
            &db,
            &WorkspaceContext {
                user_id: "other-user".into(),
                ..scope
            },
            "peer",
            id,
            &key
        )
        .is_err());
    }
}
