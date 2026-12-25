use super::*;

fn project_row(db: &Database, id: &str) -> Option<Project> {
    db.projects(None).unwrap().into_iter().find(|row| row.id == id)
}

fn folder(db: &Database, project: &Project, path: &str) -> ProjectFolderRecord {
    let row = ProjectFolderRecord {
        workspace_id: project.workspace_id.clone(), id: format!("folder-{path}"), project_id: project.id.clone(),
        path: path.into(), created_by: "alice".into(), created_at: "2026-12-01T10:00:00Z".into(),
    };
    db.insert_project_folder(&row, true).unwrap();
    row
}

fn file(db: &Database, project: &Project, path: &str) -> ProjectFileRecord {
    let row = ProjectFileRecord {
        workspace_id: project.workspace_id.clone(), id: format!("file-{path}"), project_id: project.id.clone(),
        name: path.rsplit('/').next().unwrap().into(), relative_path: path.into(), size_bytes: 13456,
        mime_type: "application/pdf".into(), sha256: "a".repeat(64), source_node_id: "audit-node".into(),
        source_address: "192.0.2.10".into(), source_http_port: 45995, uploaded_by: "alice".into(),
        uploaded_at: "2026-12-01T10:00:00Z".into(), is_local: true, http_url: None,
    };
    db.insert_project_file(&row, true).unwrap();
    row
}

pub(super) fn wiki(db: &Database, user: &str, id: &str, parent: Option<&str>, project: Option<&str>) -> Value {
    db.save_wiki_changes(&json!({
        "changes":[{"document":{"id":id,"title":id,"content":"# example","parentId":parent,"projectId":project}}]
    }), user).expect("fixture: create Wiki")["documents"][0].clone()
}

pub(super) fn remove_wiki(db: &Database, user: &str, doc: &Value) {
    db.save_wiki_changes(&json!({
        "changes":[],"deletions":[{"id":doc["id"],"expectedVersion":doc["version"]}]
    }), user).expect("fixture: delete Wiki");
}

scenario!(p01_visible_project, "项目成员可收到项目和项目任务", {
    let (alice,bob) = peers();
    let p = project(&alice, &["bob"], &[]);
    let item = task(&alice, "alice", json!({"projectId":p.id}));
    drain(&alice, &bob).expect("CHECK: project tasks applied");
    assert!(project_row(&bob, &p.id).is_some());
    assert!(stored_task(&bob, "bob", &item.id).is_some());
});
scenario!(p02_private_project, "工作区成员看不到未加入的项目和项目任务", {
    let (alice,bob) = peers();
    let p = project(&alice, &[], &[]);
    let item = task(&alice, "alice", json!({"projectId":p.id}));
    drain(&alice, &bob).expect("CHECK: projection handles hidden project");
    assert!(project_row(&bob, &p.id).is_none());
    assert!(stored_task(&bob, "bob", &item.id).is_none());
});
scenario!(p03_project_join_catches_up, "加入有积压任务的项目后补传历史", {
    let (alice,bob) = peers();
    let p = project(&alice, &[], &[]);
    let item = task(&alice, "alice", json!({"projectId":p.id}));
    drain(&alice, &bob).unwrap();
    alice.update_project(&p.id, json!({"members":["alice","bob"]}), "alice").unwrap();
    drain(&alice, &bob).expect("CHECK: project permission replay");
    assert!(stored_task(&bob, "bob", &item.id).is_some());
});
scenario!(p04_project_removed_member, "移出项目后对端访问收回", {
    let (alice,bob) = peers();
    let p = project(&alice, &["bob"], &[]);
    drain(&alice, &bob).unwrap();
    assert!(bob.require_project_read(&p.id, "bob").is_ok());
    alice.update_project(&p.id, json!({"members":["alice"]}), "alice").unwrap();
    drain(&alice, &bob).expect("CHECK: project removal delivered by previous members");
    assert!(bob.require_project_read(&p.id, "bob").is_err());
});
scenario!(p05_archive_project, "项目归档状态同步", {
    let (alice,bob) = peers();
    let p = project(&alice, &["bob"], &[]);
    drain(&alice, &bob).unwrap();
    alice.update_project(&p.id, json!({"isArchived":true,"archivedAt":"2026-12-01T10:00:00Z"}), "alice").unwrap();
    drain(&alice, &bob).expect("CHECK: project archive");
    assert_eq!(project_row(&bob, &p.id).unwrap().is_archived, Some(true));
});
scenario!(p06_project_transfer, "项目所有权交给另一台设备的成员", {
    let (alice,bob) = peers();
    let p = project(&alice, &["bob"], &[]);
    drain(&alice, &bob).unwrap();
    alice.transfer_project(&p.id, "bob", "alice").unwrap();
    drain(&alice, &bob).expect("CHECK: project ownership transfer");
    assert_eq!(project_row(&bob, &p.id).unwrap().created_by, "bob");
});
scenario!(p07_project_delete, "项目删除通知能到达原有成员", {
    let (alice,bob) = peers();
    let p = project(&alice, &["bob"], &[]);
    drain(&alice, &bob).unwrap();
    alice.delete_project(&p.id, "alice").unwrap();
    drain(&alice, &bob).expect("CHECK: project deletion");
    assert!(project_row(&bob, &p.id).is_none(), "CHECK: deleted source project still visible for remote member");
});
scenario!(p08_state_create, "项目自定义状态与引用该状态的任务一起同步", {
    let (alice,bob) = peers();
    let p = project(&alice, &["bob"], &[]);
    let state = alice.create_state(json!({"name":"Audit ready","group":"started","projectId":p.id}), "alice").unwrap();
    let item = task(&alice, "alice", json!({"projectId":p.id,"stateId":state.id}));
    drain(&alice, &bob).expect("CHECK: project state and task import");
    assert!(bob.state_by_id(&state.id).unwrap().is_some());
    assert_eq!(stored_task(&bob, "bob", &item.id).unwrap().state_id.as_deref(), Some(state.id.as_str()));
});
scenario!(p09_state_reorder, "项目状态排序对成员一并生效", {
    let (alice,bob) = peers();
    let p = project(&alice, &["bob"], &[]);
    let state = alice.create_state(json!({"name":"Audit ready","group":"started","projectId":p.id}), "alice").unwrap();
    drain(&alice, &bob).unwrap();
    alice.reorder_states(Some(&p.id), vec![state.id.clone()], "alice").unwrap();
    drain(&alice, &bob).expect("CHECK: project state reorder");
    assert_eq!(bob.state_by_id(&state.id).unwrap().unwrap().sequence, 0, "CHECK: state order not replicated");
});
scenario!(p10_state_delete, "从项目移除状态后远端不会保留该状态", {
    let (alice,bob) = peers();
    let p = project(&alice, &["bob"], &[]);
    let state = alice.create_state(json!({"name":"Audit ready","group":"started","projectId":p.id}), "alice").unwrap();
    drain(&alice, &bob).unwrap();
    alice.delete_state(&state.id, "alice").unwrap();
    drain(&alice, &bob).expect("CHECK: project state deletion");
    assert!(bob.state_by_id(&state.id).unwrap().is_none(), "CHECK: remote project still has deleted state");
});
scenario!(p11_project_folder_metadata, "共享项目目录信息跨端同步", {
    let (alice,bob) = peers();
    let p = project(&alice, &["bob"], &[]);
    let f = folder(&alice, &p, "共同文档/2026");
    drain(&alice, &bob).expect("CHECK: project folder metadata");
    assert!(bob.project_folders(&p.id).unwrap().iter().any(|row| row.id == f.id && row.path == f.path));
});
scenario!(p12_project_file_metadata, "项目文件索引保留路径、来源和哈希", {
    let (alice,bob) = peers();
    let p = project(&alice, &["bob"], &[]);
    let f = file(&alice, &p, "共同文档/中文.pdf");
    drain(&alice, &bob).expect("CHECK: project file metadata");
    let saw = bob.project_file_by_id(&f.id).unwrap().expect("CHECK: file entry");
    assert_eq!((saw.relative_path, saw.sha256, saw.source_node_id, saw.size_bytes), (f.relative_path, f.sha256, f.source_node_id, f.size_bytes));
});
scenario!(p13_project_folder_delete, "远端项目目录删除时一并移除目录下的文件", {
    let (alice,bob) = peers();
    let p = project(&alice, &["bob"], &[]);
    let f = folder(&alice, &p, "Reports_100%");
    let child = file(&alice, &p, "Reports_100%/sub/data.pdf");
    let other = file(&alice, &p, "ReportsX1000/data.pdf");
    assert_eq!(alice.project_folder_descendant_files(&f.id).unwrap(), vec![(p.id.clone(), child.id.clone())]);
    drain(&alice, &bob).unwrap();
    alice.delete_project_folder(&f.id, "alice").unwrap();
    drain(&alice, &bob).expect("CHECK: remote folder tombstone");
    assert!(bob.project_file_by_id(&child.id).unwrap().is_none());
    assert!(bob.project_file_by_id(&other.id).unwrap().is_some());
});
scenario!(p14_project_file_delete, "删除一个项目文件时保留其他文件", {
    let (alice,bob) = peers();
    let p = project(&alice, &["bob"], &[]);
    let f = file(&alice, &p, "Audit/one.pdf");
    let other = file(&alice, &p, "Audit/two.pdf");
    drain(&alice, &bob).unwrap();
    alice.delete_project_file(&f.id, "alice").unwrap();
    drain(&alice, &bob).expect("CHECK: remote file tombstone");
    assert!(bob.project_file_by_id(&f.id).unwrap().is_none());
    assert!(bob.project_file_by_id(&other.id).unwrap().is_some());
});
scenario!(p15_workspace_wiki, "工作区 Wiki 父页和子页均可补传", {
    let (alice,bob) = peers();
    wiki(&alice, "alice", "root", None, None);
    wiki(&alice, "alice", "child", Some("root"), None);
    drain(&alice, &bob).expect("CHECK: Wiki tree");
    assert_eq!(bob.wiki_page("child", "bob").unwrap()["parentId"], "root");
});
scenario!(p16_wiki_project_privacy, "未加入项目的成员看不到项目 Wiki", {
    let (alice,bob) = peers();
    let p = project(&alice, &[], &[]);
    wiki(&alice, "alice", "restricted", None, Some(&p.id));
    drain(&alice, &bob).expect("CHECK: Wiki projection");
    assert!(bob.wiki_page("restricted", "bob").is_err());
});
scenario!(p17_wiki_delete_leaf, "删除 Wiki 叶子页后保留父页", {
    let (alice,bob) = peers();
    wiki(&alice, "alice", "root", None, None);
    let child = wiki(&alice, "alice", "child", Some("root"), None);
    drain(&alice, &bob).unwrap();
    remove_wiki(&alice, "alice", &child);
    drain(&alice, &bob).expect("CHECK: Wiki leaf deletion");
    assert!(bob.wiki_page("root", "bob").is_ok());
    assert!(bob.wiki_page("child", "bob").is_err());
});
scenario!(p18_wiki_module_resume, "接收端 Wiki 模块恢复后补传项目文档", {
    let (alice,bob) = peers();
    bob.set_feature_enabled("wiki", false).unwrap();
    let p = project(&alice, &["bob"], &[]);
    wiki(&alice, "alice", "delayed-wiki", None, Some(&p.id));
    drain(&alice, &bob).expect("CHECK: disabled Wiki does not stop project feed");
    assert!(project_row(&bob, &p.id).is_some());
    bob.set_feature_enabled("wiki", true).unwrap();
    drain(&alice, &bob).expect("CHECK: Wiki backlog restored");
    assert!(bob.wiki_page("delayed-wiki", "bob").is_ok());
});

scenario!(o20_wiki_concurrent_delete_and_create, "离线创建子页与删除父页的两种顺序都保留可访问子页", {
    let (alice,bob)=peers();
    let parent=wiki(&alice,"alice","gone",None,None);
    drain(&alice,&bob).unwrap();
    remove_wiki(&alice,"alice",&parent);
    for id in ["child-a","child-b"] { wiki(&bob,"bob",id,Some("gone"),None); }
    drain(&alice,&bob).unwrap();
    drain(&bob,&alice).unwrap();
    for (db,user) in [(&alice,"alice"),(&bob,"bob")] {
        assert!(db.wiki_page("gone",user).is_err());
        for id in ["child-a","child-b"] {
            assert!(db.wiki_page(id,user).unwrap()["parentId"].is_null());
            assert!(db.wiki_pages(user).unwrap().iter().any(|p|p["id"]==id));
        }
    }
});
scenario!(o21_wiki_promoted_child_keeps_project_visibility, "提到顶层的子页在再次编辑后沿用原项目可见范围", {
    let (alice,_bob)=peers();
    let p=project(&alice,&[],&[]);
    wiki(&alice,"alice","restricted",None,Some(&p.id));
    wiki(&alice,"alice","note",Some("restricted"),None);
    alice.conn.execute("UPDATE wiki_documents SET deleted=1 WHERE id='restricted'",[]).unwrap();
    alice.reconcile_wiki_tree("restricted").unwrap();
    let mut doc=alice.wiki_page("note","alice").unwrap();
    assert!(doc["parentId"].is_null());
    doc["content"]=json!("edited");
    alice.save_wiki_changes(&json!({"changes":[{"document":doc,"expectedVersion":doc["version"]}]}),"alice").unwrap();
    assert_eq!(alice.wiki_page("note","alice").unwrap()["content"],"edited");
    assert!(alice.wiki_page("note","bob").is_err());
    assert!(!alice.wiki_pages("bob").unwrap().iter().any(|p|p["id"]=="note"));
});
