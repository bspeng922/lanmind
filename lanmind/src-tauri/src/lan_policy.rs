//! Business authorization for authenticated, workspace-scoped LAN items.
use super::*;

pub(crate) enum LanDecision {
    Apply,
    WaitForAccess,
    Reject(&'static str),
}
use LanDecision::*;

impl Database {
    pub(crate) fn lan_policy(&self, op: &SyncOperation) -> Result<LanDecision, String> {
        let actor = &op.node_id;
        let id = &op.entity_id;
        let payload = &op.payload;
        let (kind, action) = (op.entity_type.as_str(), op.action.as_str());
        let seen: bool = self.conn.query_row("SELECT EXISTS(SELECT 1 FROM sync_operations WHERE workspace_id=active_workspace_id() AND id=?)", [&op.id], |r|r.get(0)).map_err(|e|e.to_string())?;
        if seen && !(kind == "task" && matches!(action, "update" | "trash" | "restore" | "purge")) {
            return Ok(Apply);
        }
        let admitted: bool = self.conn.query_row("SELECT EXISTS(SELECT 1 FROM workspace_members WHERE workspace_id=active_workspace_id() AND user_id=? AND status='member')", [actor], |r|r.get(0)).map_err(|e|e.to_string())?;
        if !admitted {
            return Ok(WaitForAccess);
        }
        if payload["id"].as_str().is_some_and(|v| v != id) {
            return Ok(Reject("identity"));
        }
        let project_role = |project: &str| -> Result<(bool, bool), String> {
            let Some(p) = self.projects(None)?.into_iter().find(|p| p.id == project) else {
                return Ok((false, false));
            };
            let admin = p.created_by == *actor || p.admins.contains(actor);
            Ok((admin || p.members.contains(actor), admin))
        };
        let taken = |table: &str| -> Result<bool, String> {
            self.conn
                .query_row(
                    &format!("SELECT EXISTS(SELECT 1 FROM {table} WHERE id=?)"),
                    [id],
                    |r| r.get(0),
                )
                .map_err(|e| e.to_string())
        };
        match (kind, action) {
            ("wiki_document", "create" | "update" | "delete") => {
                if payload["id"] != *id || payload["parentId"].as_str()==Some(id) ||
                    (action != "delete" && (payload["projectId"].as_str()!=op.scope_id.as_deref()
                        || payload["title"].as_str().is_none_or(|s|s.chars().count()>500)
                        || payload["content"].as_str().is_none_or(|s|s.chars().count()>500_000))) {
                    return Ok(Reject("wiki_shape"));
                }
                let previous:Option<String>=self.conn.query_row("SELECT payload_json FROM wiki_documents WHERE workspace_id=active_workspace_id() AND id=? AND deleted=0",[id],|r|r.get(0)).optional().map_err(|e|e.to_string())?;
                let old=previous.map(|s|serde_json::from_str(&s)).transpose().map_err(|e|e.to_string())?;
                if let Err(error)=self.check_wiki_change(old.as_ref(), (action!="delete").then_some(payload), actor) {
                    return match error.as_str() {
                        "WIKI_READ_ONLY"=>Ok(WaitForAccess),
                        "文档已锁定，请先解锁"=>Ok(Reject("wiki_locked")),
                        _=>Err(error),
                    };
                }
            }
            ("workspace", "update") => {
                let ws = self.workspace_record()?;
                if ws.id != *id
                    || payload["id"] != ws.id
                    || payload["ownerId"] != ws.owner_id
                    || payload["slug"] != ws.slug
                {
                    return Ok(Reject("workspace_identity"));
                }
                if ws.owner_id != *actor
                    && !self
                        .workspace_members(id)?
                        .iter()
                        .any(|m| m.user_id == *actor && m.status == "member" && m.role == "admin")
                {
                    return Ok(WaitForAccess);
                }
            }
            ("workspace_member", _) => {
                let control = &payload["membershipControl"];
                if control["issuerId"] != *actor
                    || control["owner"].as_str().is_none_or(str::is_empty)
                {
                    return Ok(Reject("membership_issuer"));
                }
            }
            ("project", "create") => {
                if payload["createdBy"] != *actor || payload["id"] != *id || taken("projects")? {
                    return Ok(Reject("project_identity"));
                }
            }
            ("project", "transfer") if payload["id"] != *id => {
                return Ok(Reject("project_identity"))
            }
            ("task", "create") => {
                if payload["creatorId"] != *actor || payload["id"] != *id {
                    return Ok(Reject("task_identity"));
                }
                if let Some(project) = payload["projectId"].as_str() {
                    if !project_role(project)?.0 {
                        return Ok(WaitForAccess);
                    }
                }
            }
            ("task", "update" | "delete") => {
                let (task, _, _) = self.recycle_task(id)?;
                if !self.can_write_task(&task, actor) {
                    return Ok(WaitForAccess);
                }
                if let Some(project) = payload["projectId"].as_str() {
                    if !project_role(project)?.0 {
                        return Ok(WaitForAccess);
                    }
                }
            }
            ("task_assignment", "create") if payload["assignerId"] != *actor => {
                return Ok(Reject("assignment_author"))
            }
            ("task_comment", _) => {
                if action != "delete" && (payload["authorId"] != *actor || payload["id"] != *id) {
                    return Ok(Reject("comment_author"));
                }
                let Some(task_id) = payload["taskId"].as_str() else {
                    return Ok(Reject("comment_task"));
                };
                if self.task_is_purged(task_id)? {
                    return Ok(Apply);
                }
                if action != "create" {
                    let matching: bool = self.conn.query_row("SELECT EXISTS(SELECT 1 FROM task_comments WHERE workspace_id=active_workspace_id() AND id=? AND task_id=? AND author_id=?)", params![id,task_id,actor], |r|r.get(0)).map_err(|e|e.to_string())?;
                    if !matching {
                        return Ok(Reject("comment_identity"));
                    }
                }
                let (task, _, _) = self.recycle_task(task_id)?;
                if !self.recycle_visible(&task, actor) {
                    return Ok(WaitForAccess);
                }
            }
            ("chat_message", "create") => {
                if payload["senderId"] != *actor || payload["id"] != *id || taken("chat_messages")?
                {
                    return Ok(Reject("message_identity"));
                }
                if let Some(group_id) = payload["groupId"].as_str() {
                    if !self
                        .chat_groups_for_user(actor)?
                        .iter()
                        .any(|g| g.id == group_id)
                    {
                        return Ok(WaitForAccess);
                    }
                }
            }
            ("chat_group", "create") => {
                if payload["createdBy"] != *actor || payload["id"] != *id || taken("chat_groups")? {
                    return Ok(Reject("group_identity"));
                }
                if let Some(project) = payload["projectId"].as_str() {
                    if !project_role(project)?.0 {
                        return Ok(WaitForAccess);
                    }
                }
            }
            ("chat_group", _) => {
                let Some(group) = self.chat_groups()?.into_iter().find(|g| g.id == *id) else {
                    return Ok(WaitForAccess);
                };
                if group.created_by != *actor
                    && (action != "update" || !group.admin_ids.contains(actor))
                {
                    return Ok(WaitForAccess);
                }
                if action == "update" && payload["createdBy"] != group.created_by {
                    return Ok(Reject("group_owner"));
                }
                if action == "transfer"
                    && !group
                        .member_ids
                        .iter()
                        .any(|member| payload["createdBy"] == *member)
                {
                    return Ok(Reject("group_target"));
                }
                if let Some(project) = payload["projectId"].as_str() {
                    if !project_role(project)?.0 {
                        return Ok(WaitForAccess);
                    }
                }
            }
            ("group_announcement", _) => {
                let Some(group) = self
                    .chat_groups()?
                    .into_iter()
                    .find(|g| payload["groupId"] == g.id)
                else {
                    return Ok(WaitForAccess);
                };
                if group.created_by != *actor && !group.admin_ids.contains(actor) {
                    return Ok(WaitForAccess);
                }
                let old: Option<(String,String)> = self.conn.query_row("SELECT group_id,author_id FROM group_announcements WHERE workspace_id=active_workspace_id() AND id=?",[id],|r|Ok((r.get(0)?,r.get(1)?))).optional().map_err(|e|e.to_string())?;
                if let Some((group_id, author)) = old {
                    if group_id != group.id || (action != "delete" && payload["authorId"] != author)
                    {
                        return Ok(Reject("announcement_identity"));
                    }
                } else if action == "create"
                    && (payload["authorId"] != *actor || taken("group_announcements")?)
                {
                    return Ok(Reject("announcement_author"));
                }
            }
            ("state", _) => {
                let scope = op.scope_id.as_deref();
                if let Some(project) = scope {
                    if !project_role(project)?.1 {
                        return Ok(WaitForAccess);
                    }
                }
                let owner = scope.is_none().then_some(actor.as_str());
                if matches!(action, "create" | "update")
                    && (payload["id"] != *id
                        || payload["projectId"].as_str() != scope
                        || payload["ownerId"].as_str() != owner)
                {
                    return Ok(Reject("state_identity"));
                }
                let ids = if action == "reorder" {
                    payload["ids"]
                        .as_array()
                        .into_iter()
                        .flatten()
                        .filter_map(Value::as_str)
                        .collect()
                } else {
                    vec![id.as_str()]
                };
                for key in ids {
                    let mismatch: bool = self.conn.query_row("SELECT EXISTS(SELECT 1 FROM states WHERE id=? AND (workspace_id<>active_workspace_id() OR project_id IS NOT ? OR owner_id IS NOT ?))",params![key,scope,owner],|r|r.get(0)).map_err(|e|e.to_string())?;
                    if mismatch {
                        return Ok(Reject("state_scope"));
                    }
                }
            }
            ("project_file" | "project_folder", _) => {
                let Some(project) = op.scope_id.as_deref() else {
                    return Ok(Reject("file_project"));
                };
                if payload["projectId"] != project || payload["id"] != *id {
                    return Ok(Reject("file_identity"));
                }
                let (member, admin) = project_role(project)?;
                if !member {
                    return Ok(WaitForAccess);
                }
                let (table, field, column) = if kind == "project_file" {
                    ("project_files", "uploadedBy", "uploaded_by")
                } else {
                    ("project_folders", "createdBy", "created_by")
                };
                if action == "create" {
                    if payload[field] != *actor || taken(table)? {
                        return Ok(Reject("file_author"));
                    }
                } else {
                    let (original,creator): (String,String) = self.conn.query_row(&format!("SELECT project_id,{column} FROM {table} WHERE workspace_id=active_workspace_id() AND id=?"), [id], |r|Ok((r.get(0)?,r.get(1)?))).map_err(|e|e.to_string())?;
                    if original != project {
                        return Ok(Reject("file_project"));
                    }
                    if !admin && creator != *actor {
                        return Ok(WaitForAccess);
                    }
                }
            }
            _ => {}
        }
        Ok(Apply)
    }
}
