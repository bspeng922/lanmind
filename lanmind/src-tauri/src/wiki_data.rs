//! Incremental Wiki writes shared by the editor, Agent and MCP.
use crate::db::Database;
use chrono::Utc;
use rusqlite::{params, OptionalExtension};
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};

impl Database {
    pub(crate) fn wiki_pages(&self, user: &str) -> Result<Vec<Value>, String> {
        self.require_feature("wiki")?;
        let ws = self.workspace_context()?.workspace_id;
        let mut stmt = self.conn.prepare("SELECT id,payload_json,version,deferred_parent IS NOT NULL FROM wiki_documents WHERE workspace_id=? AND deleted=0 ORDER BY rowid").map_err(|e|e.to_string())?;
        let rows = stmt
            .query_map(params![ws], |r| {
                Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?, r.get::<_, i64>(2)?,r.get::<_, bool>(3)?))
            })
            .map_err(|e| e.to_string())?;
        let mut pages = Vec::new();
        let mut restricted = HashSet::new();
        for row in rows {
            let (id, raw, version, deferred) = row.map_err(|e| e.to_string())?;
            if deferred && self.require_wiki_read(&id,user).is_err() { restricted.insert(id.clone()); }
            let document: Value = serde_json::from_str(&raw).map_err(|e| e.to_string())?;
            pages.push((id, document, version));
        }
        let readable = {
            let projects: HashSet<_> = if pages.iter().any(|(_, page, _)| page["projectId"].is_string()) {
                self.projects(Some(user))?.into_iter().map(|project| project.id).collect()
            } else {
                HashSet::new()
            };
            let by_id: HashMap<_, _> = pages.iter().map(|(id, page, _)| (id.as_str(), page)).collect();
            let mut visibility = HashMap::with_capacity(pages.len());
            let mut path = Vec::new();
            for (id, _, _) in &pages {
                let mut cursor = id.as_str();
                let allowed = loop {
                    if let Some(&allowed) = visibility.get(cursor) {
                        break allowed;
                    }
                    if restricted.contains(cursor) { break false; }
                    let Some(page) = by_id.get(cursor) else { break false };
                    // A second visit before the chain resolves means it contains a cycle.
                    visibility.insert(cursor, false);
                    path.push(cursor);
                    if page["projectId"].as_str().is_some_and(|project| !projects.contains(project)) {
                        break false;
                    }
                    let Some(parent) = page["parentId"].as_str() else { break true };
                    cursor = parent;
                };
                for id in path.drain(..) {
                    visibility.insert(id, allowed);
                }
            }
            pages.iter().map(|(_, page, _)| {
                page["id"].as_str().is_some_and(|id| visibility.get(id) == Some(&true))
            }).collect::<Vec<_>>()
        };
        Ok(pages.into_iter().zip(readable).filter_map(|((_, mut page, version), allowed)| {
            if !allowed { return None; }
            page["version"] = json!(version);
            Some(page)
        }).collect())
    }
    pub(crate) fn wiki_page(&self, id: &str, user: &str) -> Result<Value, String> {
        self.require_feature("wiki")?;
        self.require_wiki_read(id, user)?;
        let ws = self.workspace_context()?.workspace_id;
        let (raw,version):(String,i64)=self.conn.query_row("SELECT payload_json,version FROM wiki_documents WHERE workspace_id=? AND id=? AND deleted=0",params![ws,id],|r|Ok((r.get(0)?,r.get(1)?))).map_err(|_|"文档不存在或无权读取".to_string())?;
        let mut page: Value = serde_json::from_str(&raw).map_err(|e| e.to_string())?;
        page["version"] = json!(version);
        Ok(page)
    }
    pub(crate) fn check_wiki_change(&self, old: Option<&Value>, new: Option<&Value>, user: &str) -> Result<(), String> {
        let writable: bool = self.conn.query_row("SELECT EXISTS(SELECT 1 FROM workspace_members WHERE workspace_id=active_workspace_id() AND user_id=? AND status='member' AND role IN ('owner','admin','member'))",[user], |row|row.get(0)).map_err(|e|e.to_string())?;
        if !writable { return Err("WIKI_READ_ONLY".into()); }
        for page in [old, new].into_iter().flatten() {
            if let Some(project) = page["projectId"].as_str() {
                if !self.projects(Some(user))?.iter().any(|p|p.id==project && p.is_archived != Some(true)) {
                    return Err("WIKI_READ_ONLY".into());
                }
            }
        }
        if let Some(previous) = old.filter(|page|page["isLocked"]==true) {
            let unchanged = new.is_some_and(|next| ["title","content","parentId","projectId","sortOrder","icon","tags"].iter().all(|&field|previous[field]==next[field]));
            if !unchanged { return Err("文档已锁定，请先解锁".into()); }
        }
        Ok(())
    }

    pub(crate) fn write_wiki_page(
        &self,
        document: &Value,
        expected: Option<i64>,
        user: &str,
    ) -> Result<Value, String> {
        self.require_feature("wiki")?;
        let ws = self.workspace_context()?.workspace_id;
        let id = document["id"]
            .as_str()
            .filter(|s| !s.is_empty())
            .ok_or("文档 ID 无效")?;
        let previous:Option<(String,i64,i64)>=self.conn.query_row("SELECT payload_json,version,deleted FROM wiki_documents WHERE workspace_id=? AND id=?",params![ws,id],|r|Ok((r.get(0)?,r.get(1)?,r.get(2)?))).optional().map_err(|e|e.to_string())?;
        if document["workspaceId"].as_str().is_some_and(|id| id != ws) {
            return Err("文档工作区不一致".into());
        }
        match (&previous, expected) {
            (None, None) => {}
            (Some((_, v, 0)), Some(e)) if *v == e => {
                self.require_wiki_read(id, user)?;
            }
            _ => {
                return Err("VERSION_CONFLICT: 文档已更新或删除，请重新读取；本地草稿已保留".into())
            }
        }
        let mut p = serde_json::Map::new();
        for field in [
            "id",
            "title",
            "content",
            "parentId",
            "projectId",
            "sortOrder",
            "isLocked",
            "icon",
            "tags",
        ] {
            if let Some(value) = document.get(field) {
                p.insert(field.into(), value.clone());
            }
        }
        let mut p = Value::Object(p);
        p["title"] = json!(p["title"].as_str().unwrap_or("").trim());
        p["content"] = json!(p["content"].as_str().unwrap_or(""));
        let mut tags = Vec::new();
        if let Some(values) = p["tags"].as_array() {
            for value in values {
                if let Some(tag) = value.as_str().map(str::trim).filter(|tag| !tag.is_empty()) {
                    if !tags.iter().any(|existing| existing == tag) {
                        tags.push(tag.to_owned());
                    }
                }
            }
        }
        p["tags"] = json!(tags);
        if p["title"].as_str().unwrap().chars().count() > 500
            || p["content"].as_str().unwrap().chars().count() > 500_000
        {
            return Err("Wiki 标题最多 500 字符，正文最多 500000 字符".into());
        }
        if let Some(project) = p["projectId"].as_str() {
            self.require_project_read(project, user)?;
        }
        let mut cursor = p["parentId"].as_str().map(str::to_owned);
        let mut seen = std::collections::HashSet::from([id.to_owned()]);
        while let Some(parent) = cursor {
            if !seen.insert(parent.clone()) {
                return Err("文档父级关系存在循环".into());
            }
            let parent = self.wiki_page(&parent, user)?;
            cursor = parent["parentId"].as_str().map(str::to_owned);
        }
        let old = previous
            .as_ref()
            .map(|(raw, _, _)| serde_json::from_str::<Value>(raw).map_err(|e| e.to_string()))
            .transpose()?;
        self.check_wiki_change(old.as_ref(), Some(&p), user)?;
        let now = Utc::now().to_rfc3339();
        p["workspaceId"] = json!(ws);
        p["createdAt"] = old
            .as_ref()
            .and_then(|o| o.get("createdAt"))
            .cloned()
            .unwrap_or(json!(now));
        p["updatedAt"] = json!(now);
        p["favorite"] = json!(false);
        // An edit to a promoted child must preserve inherited visibility. A
        // move to an explicit parent supersedes the retained edge.
        if previous.is_some() && p["parentId"].is_null() {
            let retained:Option<String>=self.conn.query_row("SELECT deferred_parent FROM wiki_documents WHERE workspace_id=? AND id=?",params![ws,id],|r|r.get(0)).map_err(|e|e.to_string())?;
            if let Some(parent)=retained {p["parentId"]=json!(parent);}
        }
        self.log_operation(
            "wiki_document",
            id,
            if old.is_some() { "update" } else { "create" },
            p.clone(),
            user,
            p["projectId"].as_str(),
        )?;
        let version = self
            .setting("localClock")?
            .unwrap_or_default()
            .parse::<i64>()
            .map_err(|e| e.to_string())?;
        self.conn.execute("INSERT INTO wiki_documents(workspace_id,id,project_id,payload_json,deleted,version) VALUES(?,?,?,?,0,?) ON CONFLICT(workspace_id,id) DO UPDATE SET project_id=excluded.project_id,payload_json=excluded.payload_json,deleted=0,deferred_parent=NULL,version=excluded.version",params![ws,id,p["projectId"].as_str(),p.to_string(),version]).map_err(|e|e.to_string())?;
        self.reconcile_wiki_tree(id)?;
        self.wiki_page(id,user)
    }
    pub(crate) fn save_wiki_changes(&self, payload: &Value, user: &str) -> Result<Value, String> {
        self.workspace_transaction("wiki_changes",||{
            let mut pages=Vec::new();
            let mut pending=payload["changes"].as_array().cloned().ok_or("缺少 changes")?;
            while !pending.is_empty() {
                let index=pending.iter().position(|change| {
                    let parent=change["document"]["parentId"].as_str();
                    !pending.iter().any(|other|other["document"]["id"].as_str()==parent&&parent.is_some())
                }).ok_or("文档父级关系存在循环")?;
                let change=pending.remove(index);
                let expected=change["expectedVersion"].as_i64();
                pages.push(self.write_wiki_page(&change["document"],expected,user)?);
            }
            let mut deletions=payload["deletions"].as_array().cloned().unwrap_or_default();
            if deletions.len() > 1 {
                let all_pages = self.wiki_pages(user)?;
                let parents: HashMap<_, _> = all_pages.iter().filter_map(|page| {
                    Some((page["id"].as_str()?, page["parentId"].as_str()))
                }).collect();
                deletions.sort_by_cached_key(|deletion| {
                    let mut cursor = deletion["id"].as_str();
                    let mut depth = 0;
                    while let Some(id) = cursor {
                        depth += 1;
                        if depth > parents.len() { break; }
                        cursor = parents.get(id).copied().flatten();
                    }
                    std::cmp::Reverse(depth)
                });
            }
            for deletion in &deletions {
                let id=deletion["id"].as_str().ok_or("文档 ID 无效")?;let p=self.wiki_page(id,user)?;
                self.check_wiki_change(Some(&p), None, user)?;
                if p["version"].as_i64()!=deletion["expectedVersion"].as_i64(){return Err("VERSION_CONFLICT: 文档已更新，不能删除".into());}
                let children: i64=self.conn.query_row("SELECT COUNT(*) FROM wiki_documents WHERE workspace_id=active_workspace_id() AND deleted=0 AND json_extract(payload_json,'$.parentId')=?",[id],|r|r.get(0)).map_err(|e|e.to_string())?;
                if children>0 {return Err("请同时删除或移动子页面".into());}
                self.log_operation("wiki_document",id,"delete",json!({"id":id,"workspaceId":self.workspace_context()?.workspace_id,"parentId":p["parentId"]}),user,p["projectId"].as_str())?;
                let version=self.setting("localClock")?.unwrap_or_default().parse::<i64>().map_err(|e|e.to_string())?;
                self.conn.execute("UPDATE wiki_documents SET deleted=1,version=? WHERE workspace_id=active_workspace_id() AND id=?",params![version,id]).map_err(|e|e.to_string())?;
                self.reconcile_wiki_tree(id)?;
            }
            if let Some(view)=payload.get("view"){self.save_private_data("wikiView",view)?;}
            Ok(json!({"documents":pages}))
        })
    }
}

impl Database {
    // A move can merge chains or split a previous cycle. Retain the intended
    // edge separately, so a later move can restore it regardless of arrival order.
    pub(crate) fn reconcile_wiki_tree(&self, changed: &str) -> Result<(), String> {
        // A concurrent child may have arrived before its parent's deletion.
        // Promote it for display on either delivery order and retain the
        // tombstone for the inherited project checks.
        self.conn.execute("UPDATE wiki_documents SET deferred_parent=?1,payload_json=json_set(payload_json,'$.parentId',NULL)
            WHERE workspace_id=active_workspace_id() AND deleted=0 AND json_extract(payload_json,'$.parentId')=?1
            AND EXISTS(SELECT 1 FROM wiki_documents WHERE workspace_id=active_workspace_id() AND id=?1 AND deleted=1)", [changed]).map_err(|e|e.to_string())?;
        let mut starts = vec![changed.to_owned()];
        let mut query=self.conn.prepare_cached("SELECT id FROM wiki_documents WHERE workspace_id=active_workspace_id() AND deleted=0 AND deferred_parent IS NOT NULL").map_err(|e|e.to_string())?;
        let rows=query.query_map([], |r|r.get::<_,String>(0)).map_err(|e|e.to_string())?;
        for row in rows { starts.push(row.map_err(|e|e.to_string())?); }
        let mut read=self.conn.prepare_cached("SELECT json_extract(payload_json,'$.parentId'),deferred_parent FROM wiki_documents WHERE workspace_id=active_workspace_id() AND deleted=0 AND id=?").map_err(|e|e.to_string())?;
        let mut done=HashSet::new();
        for start in starts {
            let mut chain:Vec<(String,bool)>=Vec::new();
            let mut positions:HashMap<String,usize>=HashMap::new();
            let mut cursor=Some(start);
            let mut cut=None;
            while let Some(id)=cursor {
                if let Some(&index)=positions.get(&id) {
                    cut=(index..chain.len()).min_by_key(|&n| &chain[n].0);
                    break;
                }
                if !done.insert(id.clone()) { break; }
                let edge:Option<(Option<String>,Option<String>)>=read.query_row([&id],|r|Ok((r.get(0)?,r.get(1)?))).optional().map_err(|e|e.to_string())?;
                let Some((visible,deferred))=edge else {
                    cut=chain.len().checked_sub(1);
                    // A missing parent can be shared by multiple chains.
                    done.remove(&id);
                    break;
                };
                cursor=deferred.clone().or(visible);
                positions.insert(id.clone(),chain.len());
                chain.push((id,deferred.is_some()));
            }
            for (index,(id,hidden)) in chain.iter().enumerate() {
                if hidden == &(cut == Some(index)) { continue; }
                let sql=if *hidden {
                    "UPDATE wiki_documents SET payload_json=json_set(payload_json,'$.parentId',deferred_parent),deferred_parent=NULL WHERE workspace_id=active_workspace_id() AND id=?"
                } else {
                    "UPDATE wiki_documents SET deferred_parent=json_extract(payload_json,'$.parentId'),payload_json=json_set(payload_json,'$.parentId',NULL) WHERE workspace_id=active_workspace_id() AND id=?"
                };
                self.conn.execute(sql,[id]).map_err(|e|e.to_string())?;
            }
        }
        Ok(())
    }
}
