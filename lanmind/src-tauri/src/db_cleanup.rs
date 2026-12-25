//! Database Local Data Cleanup Module
//!
//! CALLING SPEC:
//!     db.clear_local_data(&options, workspace_id, operator) -> Result<ClearDataResult, String>
//!
//! CONTRACT:
//!     - Input:
//!         - options: ClearDataOptions specifying:
//!             - tasks (bool): whether to clear tasks, comments, notifications
//!             - wiki (bool): whether to clear wiki documents and views
//!             - chat (bool): whether to clear chat messages and group announcements
//!             - ai (bool): whether to clear AI conversations, runs, and messages
//!             - scope (Option<String>): "current" (default, active workspace) or "all" (all local data)
//!         - workspace_id: ID of the target workspace for "current" scope
//!         - operator: ID of user triggering the cleanup
//!     - Output:
//!         - ClearDataResult containing deleted counts and operation summary
//!     - Side effects:
//!         - Deletes corresponding records from SQLite tables
//!         - Runs PRAGMA optimize
//!     - Preserves:
//!         - User profiles, project structures, memberships, workspace definitions, AI model configs

use crate::db::Database;
use crate::models::{ClearDataOptions, ClearDataResult};
use rusqlite::params;

#[derive(serde::Serialize, serde::Deserialize, PartialEq, Debug)]
#[serde(rename_all = "camelCase")]
pub(crate) struct CleanupReview {
    pub pending: i64,
    pub local: i64,
    last_sequence: i64,
    last_pending: i64,
}

impl Database {
    pub(crate) fn cleanup_review(
        &self,
        options: &ClearDataOptions,
    ) -> Result<CleanupReview, String> {
        let scope = self.workspace_context()?;
        let ws = match options.scope.as_deref().unwrap_or("current") {
            "current" => Some(scope.workspace_id),
            "all" => None,
            _ => return Err("INVALID_CLEANUP_SCOPE".into()),
        };
        let mut types = vec![];
        if options.tasks {
            types.extend([
                "task",
                "task_comment",
                "task_assignment",
                "task_attachment",
                "task_assignment_notification",
            ]);
        }
        if options.wiki {
            types.push("wiki_document");
        }
        if options.chat {
            types.extend(["chat_message", "group_announcement"]);
        }
        let types = serde_json::to_string(&types).map_err(|e| e.to_string())?;
        let (local,last_sequence) = self.conn.query_row(
            "SELECT count(*),COALESCE(max(s.sequence),0) FROM sync_operations o JOIN lan_sync_sequence s ON s.operation_id=o.id
             WHERE (?1 IS NULL OR o.workspace_id=?1) AND o.node_id=?2 AND o.entity_type IN (SELECT value FROM json_each(?3))",
            params![ws,scope.user_id,types], |r|Ok((r.get(0)?,r.get(1)?)),
        ).map_err(|e|e.to_string())?;
        let (pending,last_pending) = self.conn.query_row(
            "SELECT count(*),COALESCE(max(rowid),0) FROM lan_sync_pending WHERE (?1 IS NULL OR workspace_id=?1)
             AND json_extract(operation_json,'$.entityType') IN (SELECT value FROM json_each(?2))",
            params![ws,types], |r|Ok((r.get(0)?,r.get(1)?)),
        ).map_err(|e|e.to_string())?;
        Ok(CleanupReview {
            pending,
            local,
            last_sequence,
            last_pending,
        })
    }

    // The queue contains only the generated relative names of registered Wiki
    // files. Never follow a link or remove a newly registered replacement.
    pub(crate) fn retry_wiki_cleanup(&self, root: &std::path::Path) -> Result<usize, String> {
        let mut stmt = self
            .conn
            .prepare("SELECT workspace_id,name,file_id FROM wiki_cleanup_files LIMIT 512")
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, String>(2)?,
                ))
            })
            .map_err(|e| e.to_string())?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|e| e.to_string())?;
        for (ws, name, stored) in rows {
            if crate::web_server::wiki_asset_name(&name).is_none()
                || stored != Self::asset_storage_rel(&ws, &name)
            {
                continue;
            }
            let in_use:bool=self.conn.query_row("SELECT EXISTS(SELECT 1 FROM wiki_assets WHERE file_id=? OR (workspace_id=? AND name=?))",params![stored,ws,name],|r|r.get(0)).map_err(|e|e.to_string())?;
            if !in_use {
                let path = root.join(&stored);
                if path
                    .ancestors()
                    .take(4)
                    .any(|part| crate::desktop_policy::check_path(part).is_err())
                {
                    continue;
                }
                if let Err(e) = std::fs::remove_file(path) {
                    if e.kind() != std::io::ErrorKind::NotFound {
                        continue;
                    }
                }
            }
            self.conn
                .execute("DELETE FROM wiki_cleanup_files WHERE file_id=?", [stored])
                .map_err(|e| e.to_string())?;
        }
        self.conn
            .query_row("SELECT count(*) FROM wiki_cleanup_files", [], |r| r.get(0))
            .map_err(|e| e.to_string())
    }

    pub fn clear_local_data(
        &self,
        options: &ClearDataOptions,
        workspace_id: &str,
        operator: &str,
    ) -> Result<ClearDataResult, String> {
        let ws = match options.scope.as_deref().unwrap_or("current") {
            "current" if !workspace_id.is_empty() => Some(workspace_id),
            "all" => None,
            _ => return Err("INVALID_CLEANUP_SCOPE".into()),
        };
        let mut result = ClearDataResult::default();
        self.workspace_transaction("clear_local_data", || {
            // Table names and additional predicates are literals from this module only.
            let delete = |table: &str, filter: &str| -> Result<u64, String> {
                let sql = format!("DELETE FROM {table} WHERE (?1 IS NULL OR workspace_id=?1) AND {filter}");
                let count = if filter.contains("?2") {
                    self.conn.execute(&sql, params![ws, operator])
                } else {
                    self.conn.execute(&sql, params![ws])
                };
                count.map(|n| n as u64).map_err(|e| format!("{table}: {e}"))
            };
            if options.tasks {
                delete("workspace_private_data", "user_id=?2 AND feature='taskExportHistory'")?;
                delete("task_assignment_notifications", "1")?;
                result.task_comments_deleted = delete("task_comments", "1")?;
                result.tasks_deleted = delete("tasks", "1")?;
                self.clear_pending_sync(&["task", "task_comment", "task_assignment", "task_assignment_notification", "task_attachment"], ws)?;
                delete("sync_operations", "entity_type IN ('task','task_comment','task_assignment','task_assignment_notification','task_attachment')")?;
            }
            if options.wiki {
                self.clear_pending_sync(&["wiki_document"], ws)?;
                delete("wiki_shares", "1")?;
                self.conn.execute(
                    "INSERT OR IGNORE INTO wiki_cleanup_files SELECT workspace_id,name,file_id FROM wiki_assets
                     WHERE (?1 IS NULL OR workspace_id=?1) AND owner_id=?2",params![ws,operator],
                ).map_err(|e|e.to_string())?;
                delete("wiki_assets", "owner_id=?2")?;
                result.wiki_documents_deleted = delete("wiki_documents", "1")?;
                delete("workspace_private_data", "user_id=?2 AND feature IN ('wiki','wikiView')")?;
                delete("sync_operations", "entity_type='wiki_document'")?;
            }
            if options.chat {
                self.clear_pending_sync(&["chat_message", "group_announcement"], ws)?;
                delete("chat_file_offers", "user_id=?2")?;
                result.chat_messages_deleted = delete("chat_messages", "1")?;
                delete("group_announcements", "1")?;
                delete("sync_operations", "entity_type IN ('chat_message','group_announcement')")?;
            }
            if options.ai {
                for table in ["ai_tool_operations", "ai_client_messages", "ai_runs", "ai_branches"] {
                    delete(table, "user_id=?2")?;
                }
                result.ai_messages_deleted = delete("ai_messages", "user_id=?2")?;
                result.ai_conversations_deleted = delete("ai_conversations", "user_id=?2")?;
                delete("workspace_private_data", "user_id=?2 AND feature='ai'")?;
            }
            Ok(())
        })?;
        let _ = self.conn.execute_batch("PRAGMA optimize;");
        result.success = true;
        result.message = format!(
            "清理完成: 任务 {} 条，评论 {} 条，Wiki 文档 {} 篇，聊天记录 {} 条，AI 会话 {} 条（消息 {} 条）",
            result.tasks_deleted,
            result.task_comments_deleted,
            result.wiki_documents_deleted,
            result.chat_messages_deleted,
            result.ai_conversations_deleted,
            result.ai_messages_deleted
        );

        Ok(result)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::Path;

    #[test]
    fn test_clear_local_data_tasks_and_scope() {
        let db = Database::open(Path::new(":memory:")).expect("db should open");
        let ws_id = db
            .workspace_context()
            .expect("workspace should exist")
            .workspace_id;

        // Insert dummy tasks and comments
        db.conn.execute(
            "INSERT INTO tasks (id, payload_json, workspace_id, creator_id, assignee_id, updated_at, version, deleted)
             VALUES ('t1', ?1, ?2, 'u1', 'u1', '2026-01-01', 1, 0)",
            params![format!(r#"{{"workspaceId":"{ws_id}"}}"#), ws_id],
        ).unwrap();

        db.conn.execute(
            "INSERT INTO task_comments (id, task_id, author_id, created_at, updated_at, payload_json, workspace_id, deleted)
             VALUES ('c1', 't1', 'u1', '2026-01-01', '2026-01-01', '{}', ?1, 0)",
            params![ws_id],
        ).unwrap();

        // Clear current workspace tasks only
        let opts = ClearDataOptions {
            tasks: true,
            wiki: false,
            chat: false,
            ai: false,
            scope: Some("current".into()),
        };
        let mut invalid = opts;
        invalid.scope = Some("unknown".into());
        assert!(db.clear_local_data(&invalid, &ws_id, "u1").is_err());
        let opts = ClearDataOptions {
            scope: None,
            ..invalid
        };
        db.conn.execute_batch("CREATE TEMP TRIGGER stop_cleanup BEFORE DELETE ON tasks BEGIN SELECT RAISE(ABORT,'test'); END;").unwrap();
        assert!(db.clear_local_data(&opts, &ws_id, "u1").is_err());
        db.conn.execute_batch("DROP TRIGGER stop_cleanup").unwrap();
        let res = db.clear_local_data(&opts, &ws_id, "u1").unwrap();
        assert_eq!(res.tasks_deleted, 1);
        assert_eq!(res.task_comments_deleted, 1);

        let count: i64 = db
            .conn
            .query_row("SELECT COUNT(*) FROM tasks", [], |r| r.get(0))
            .unwrap();
        assert_eq!(count, 0);

        // Test scope = all
        db.conn.execute(
            "INSERT INTO tasks (id, payload_json, workspace_id, creator_id, assignee_id, updated_at, version, deleted)
             VALUES ('t2', ?1, ?2, 'u1', 'u1', '2026-01-01', 1, 0)",
            params![format!(r#"{{"workspaceId":"{ws_id}"}}"#), ws_id],
        ).unwrap();

        let opts_all = ClearDataOptions {
            tasks: true,
            wiki: false,
            chat: false,
            ai: false,
            scope: Some("all".into()),
        };
        let res_all = db.clear_local_data(&opts_all, &ws_id, "u1").unwrap();
        assert_eq!(res_all.tasks_deleted, 1);

        let final_count: i64 = db
            .conn
            .query_row("SELECT COUNT(*) FROM tasks", [], |r| r.get(0))
            .unwrap();
        assert_eq!(final_count, 0);
    }

    #[test]
    fn scoped_asset_cleanup_retries_without_touching_other_workspaces() {
        let db = Database::open(Path::new(":memory:")).unwrap();
        let ws = db.workspace_context().unwrap();
        let root = tempfile::tempdir().unwrap();
        db.store_wiki_asset(root.path(), "test.png", b"first", &ws.user_id)
            .unwrap();
        let original = root
            .path()
            .join(Database::asset_storage_rel(&ws.workspace_id, "test.png"));
        let second = db
            .create_workspace("other", None, None, &ws.user_id)
            .unwrap();
        db.switch_workspace(&second.id, &ws.user_id).unwrap();
        db.store_wiki_asset(root.path(), "test.png", b"second", &ws.user_id)
            .unwrap();
        db.switch_workspace(&ws.workspace_id, &ws.user_id).unwrap();
        let opts = ClearDataOptions {
            tasks: false,
            wiki: true,
            chat: false,
            ai: false,
            scope: None,
        };
        db.clear_local_data(&opts, &ws.workspace_id, &ws.user_id)
            .unwrap();
        assert!(original.exists());
        // A directory in place of the original file is never removed.
        std::fs::remove_file(&original).unwrap();
        std::fs::create_dir(&original).unwrap();
        assert_eq!(db.retry_wiki_cleanup(root.path()).unwrap(), 1);
        std::fs::remove_dir(&original).unwrap();
        std::fs::write(&original, b"first").unwrap();
        assert_eq!(db.retry_wiki_cleanup(root.path()).unwrap(), 0);
        assert!(!original.exists());
        assert_eq!(
            std::fs::read(
                root.path()
                    .join(Database::asset_storage_rel(&second.id, "test.png"))
            )
            .unwrap(),
            b"second"
        );
    }

    #[test]
    fn test_clear_local_data_wiki_chat_ai() {
        let db = Database::open(Path::new(":memory:")).expect("db should open");
        let ws_id = db
            .workspace_context()
            .expect("workspace should exist")
            .workspace_id;

        // Insert wiki documents
        db.conn
            .execute(
                "INSERT INTO wiki_documents (workspace_id, id, payload_json, deleted)
             VALUES (?1, 'wiki-1', '{\"title\":\"Test\"}', 0)",
                params![ws_id],
            )
            .unwrap();

        // Insert chat messages
        db.conn.execute(
            "INSERT INTO chat_messages (id, workspace_id, sender_id, receiver_id, payload_json, timestamp)
             VALUES ('m1', ?1, 'u1', 'u2', '{\"text\":\"hi\"}', '2026-01-01')",
            params![ws_id],
        ).unwrap();

        // Insert AI conversations and messages
        db.conn
            .execute(
                "INSERT INTO ai_conversations (workspace_id, user_id, id, payload_json)
             VALUES (?1, 'u1', 'ai-conv-1', '{}')",
                params![ws_id],
            )
            .unwrap();
        db.conn
            .execute(
                "INSERT INTO ai_messages (workspace_id, user_id, conversation_id, id, payload_json)
             VALUES (?1, 'u1', 'ai-conv-1', 'ai-msg-1', '{}')",
                params![ws_id],
            )
            .unwrap();

        let opts = ClearDataOptions {
            tasks: false,
            wiki: true,
            chat: true,
            ai: true,
            scope: Some("current".into()),
        };

        let res = db.clear_local_data(&opts, &ws_id, "u1").unwrap();
        assert_eq!(res.wiki_documents_deleted, 1);
        assert_eq!(res.chat_messages_deleted, 1);
        assert_eq!(res.ai_conversations_deleted, 1);
        assert_eq!(res.ai_messages_deleted, 1);

        // Verify tables are empty
        let wiki_count: i64 = db
            .conn
            .query_row("SELECT COUNT(*) FROM wiki_documents", [], |r| r.get(0))
            .unwrap();
        let chat_count: i64 = db
            .conn
            .query_row("SELECT COUNT(*) FROM chat_messages", [], |r| r.get(0))
            .unwrap();
        let ai_count: i64 = db
            .conn
            .query_row("SELECT COUNT(*) FROM ai_conversations", [], |r| r.get(0))
            .unwrap();
        let ai_msg_count: i64 = db
            .conn
            .query_row("SELECT COUNT(*) FROM ai_messages", [], |r| r.get(0))
            .unwrap();
        assert_eq!(wiki_count, 0);
        assert_eq!(chat_count, 0);
        assert_eq!(ai_count, 0);
        assert_eq!(ai_msg_count, 0);
    }
}
