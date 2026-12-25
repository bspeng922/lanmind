use super::*;
use crate::models::{ChatGroup, ChatMessage, ClearDataOptions, Project, ProjectFileRecord, ProjectFolderRecord, Task};
use rusqlite::{params, OptionalExtension};
use serde_json::Value;

macro_rules! scenario {
    ($case:ident, $title:literal, $body:block) => {
        #[test]
        fn $case() {
            let _title = $title;
            $body
        }
    };
}

fn task(db: &Database, by: &str, mut value: Value) -> Task {
    let defaults = json!({
        "title":"Audit task","description":"","priority":"P3","isShared":true,
        "sharedWith":[],"subtasks":[],"tags":[]
    });
    for (key, item) in defaults.as_object().unwrap() {
        value.as_object_mut().unwrap().entry(key).or_insert_with(|| item.clone());
    }
    db.create_task(value, by).expect("fixture: create task")
}

fn message(db: &Database, id: &str, from: &str, to: Option<&str>, group: Option<&str>, extra: Value) -> ChatMessage {
    let mut payload = json!({
        "id":id,"senderId":from,"senderName":from,"receiverId":to,"groupId":group,
        "type":"text","content":"LAN audit"
    });
    for (key, item) in extra.as_object().unwrap() {
        payload[key] = item.clone();
    }
    db.save_chat_message(payload).expect("fixture: send message")
}

fn stored_message(db: &Database, id: &str) -> Option<ChatMessage> {
    db.conn.query_row(
        "SELECT payload_json FROM chat_messages WHERE workspace_id=active_workspace_id() AND id=?",
        [id], |row| row.get::<_, String>(0)
    ).optional().unwrap().map(|raw| serde_json::from_str(&raw).unwrap())
}

fn stored_task(db: &Database, user: &str, id: &str) -> Option<Task> {
    db.tasks(Some(user)).unwrap().into_iter().find(|row| row.id == id)
}

fn group(db: &Database, members: &[&str], project: Option<&str>) -> ChatGroup {
    db.save_chat_group(json!({
        "name":"Audit group","createdBy":"alice","memberIds":members,"projectId":project
    }), "alice").expect("fixture: create group")
}

fn project(db: &Database, members: &[&str], admins: &[&str]) -> Project {
    db.create_project(json!({"name":"Audit project","members":members,"admins":admins}), "alice")
        .expect("fixture: create project")
}

fn cursor(sender: &Database, receiver: &Database) -> Option<SignedCursor> {
    receiver.lan_cursor(&receiver.current_user_id().unwrap(), &sender.current_user_id().unwrap()).unwrap()
}

fn pull(sender: &Database, receiver: &Database) -> Result<(bool, usize), String> {
    let from = sender.current_user_id()?;
    let to = receiver.current_user_id()?;
    let saved = receiver.lan_cursor(&to, &from)?;
    let page = sender.lan_page(&to, saved.as_ref().map(|c| &c.value), receiver.lan_features()?)?;
    let signed = SignedCursor { value: page.cursor, signature: "audit-feed".into() };
    let new = receiver.accept_lan_page(&to, &from, &signed, page.operations)?;
    Ok((page.finished, new.len()))
}

fn drain(sender: &Database, receiver: &Database) -> Result<(usize, usize), String> {
    let mut total = 0;
    for pages in 1..=64 {
        let (finished, applied) = pull(sender, receiver)?;
        total += applied;
        if finished { return Ok((pages, total)); }
    }
    Err("audit: feed still has pages after 64 pulls".into())
}

fn pending(db: &Database, kind: &str) -> i64 {
    db.conn.query_row(
        "SELECT count(*) FROM lan_sync_pending WHERE workspace_id=active_workspace_id() AND dependency_type=?",
        [kind], |row| row.get(0)
    ).unwrap()
}

fn record(db: &Database, id: &str, action: &str) -> SyncOperation {
    db.sync_operations(0).unwrap().0.into_iter()
        .find(|item| item.entity_id == id && item.action == action)
        .expect("fixture: operation exists")
}

fn apply(receiver: &Database, from: &str, after: i64, operations: Vec<SyncOperation>) -> Result<usize, String> {
    let me = receiver.current_user_id()?;
    let features = receiver.lan_features()?;
    let signed = SignedCursor {
        value: FeedCursor {
            log_id: "audit-delivery-order".into(), access_revision: 0, features,
            receiver_features: features, after, through: 0,
        },
        signature: "audit-feed".into()
    };
    receiver.accept_lan_page(&me, from, &signed, operations).map(|items| items.len())
}

fn learn(local: &Database, remote: &Database) {
    let who = remote.current_user_id().unwrap();
    let user = remote.users().unwrap().into_iter().find(|item| item.id == who).unwrap();
    let (signing, encryption) = remote.device_public_keys().unwrap();
    local.upsert_user(&user).unwrap();
    local.remember_device_keys(&who, &signing, &encryption).unwrap();
}

fn third(owner: &Database, other: &Database) -> Database {
    let charlie = database("charlie");
    for (left, right) in [(owner, &charlie), (&charlie, owner), (other, &charlie), (&charlie, other)] {
        learn(left, right);
    }
    owner.review_workspace_membership("charlie", true, Some("member"), "alice").unwrap();
    let packet = owner.membership_packets_for("charlie").unwrap().remove(0);
    let work = charlie.receive_membership_packet(&packet).unwrap().unwrap();
    charlie.switch_workspace(&work.id, "charlie").unwrap();
    charlie
}

mod feed { include!("feed.rs"); }
mod tasks { include!("tasks.rs"); }
mod chat { include!("chat.rs"); }
mod projects { include!("projects.rs"); }
mod ordering { include!("ordering.rs"); }
mod transport { include!("transport.rs"); }
mod benchmark { include!("benchmark.rs"); }
mod two_host { include!("two_host.rs"); }
