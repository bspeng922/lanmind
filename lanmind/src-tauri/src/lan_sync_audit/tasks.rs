use super::*;

fn task_patch(patch: Value, key: &str) {
    let (alice, bob) = peers();
    let item = task(&alice, "alice", json!({"assigneeId":"bob"}));
    drain(&alice, &bob).unwrap();
    let desired = bob.update_task(&item.id, patch, "bob").expect("fixture: assignee update");
    drain(&bob, &alice).expect("CHECK: replica can apply the assignee's update");
    let got = stored_task(&alice, "alice", &item.id).expect("CHECK: task still visible");
    let (actual, source) = (serde_json::to_value(got).unwrap(), serde_json::to_value(desired).unwrap());
    assert_eq!(actual[key], source[key], "CHECK: field {key} differs after sync");
}

scenario!(t01_title, "受派人离线修改带中文和 emoji 的标题", { task_patch(json!({"title":"跨端任务 ✅"}), "title"); });
scenario!(t02_priority, "受派人离线调整优先级", { task_patch(json!({"priority":"P1"}), "priority"); });
scenario!(t03_due_date, "同步带时区偏移的截止时间", { task_patch(json!({"dueDate":"2035-07-01T10:15:00+08:00"}), "dueDate"); });
scenario!(t04_start_date, "同步全天任务开始日期", { task_patch(json!({"startDate":"2035-06-01"}), "startDate"); });
scenario!(t05_description, "同步多行 Markdown 和清单", { task_patch(json!({"description":"# Notes\n- [ ] one\n- [x] two\n\n中文"}), "description"); });
scenario!(t06_tags, "同步受派人修改的多个标签", { task_patch(json!({"tags":["Review","跨端"]}), "tags"); });
scenario!(t07_progress, "同步进度进入进行中", { task_patch(json!({"progress":37}), "progress"); });
scenario!(t08_complete, "进度达到 100%，两端状态分组一致", { task_patch(json!({"progress":100}), "stateGroup"); });
scenario!(t09_reassign, "同步改派给原任务创建者", { task_patch(json!({"assigneeId":"alice"}), "assigneeId"); });
scenario!(t10_creator_private, "创建者私有任务不会进入其他成员的库", {
    let (alice, bob) = peers();
    let item = task(&alice, "alice", json!({"isShared":false}));
    drain(&alice, &bob).expect("CHECK: private record skipped");
    assert!(stored_task(&bob, "bob", &item.id).is_none());
    assert_eq!(pending(&bob, "tasks"), 0);
});
scenario!(t11_private_assignee, "私有任务可送达被指派人", {
    let (alice, bob) = peers();
    let item = task(&alice, "alice", json!({"assigneeId":"bob","isShared":false}));
    drain(&alice, &bob).expect("CHECK: private task assignment sync");
    let row = stored_task(&bob, "bob", &item.id).expect("CHECK: assignee can read");
    assert!(!row.is_shared);
});
scenario!(t12_private_shared_with, "定向分享任务给协作者后补传", {
    let (alice, bob) = peers();
    let item = task(&alice, "alice", json!({"isShared":false}));
    drain(&alice, &bob).unwrap();
    assert!(stored_task(&bob, "bob", &item.id).is_none());
    alice.update_task(&item.id, json!({"sharedWith":["bob"]}), "alice").unwrap();
    drain(&alice, &bob).expect("CHECK: grant triggers replay");
    assert!(stored_task(&bob, "bob", &item.id).is_some());
});
scenario!(t13_revoke_task_share, "从共享名单移除成员后关闭其任务可见性", {
    let (alice, bob) = peers();
    let item = task(&alice, "alice", json!({"isShared":false,"sharedWith":["bob"]}));
    drain(&alice, &bob).unwrap();
    assert!(stored_task(&bob, "bob", &item.id).is_some());
    alice.update_task(&item.id, json!({"sharedWith":[]}), "alice").unwrap();
    drain(&alice, &bob).expect("CHECK: revoke can sync");
    assert!(stored_task(&bob, "bob", &item.id).is_none(), "CHECK: former reader still sees task");
});
scenario!(t14_make_public, "从私有切换为共享后回放完整任务", {
    let (alice, bob) = peers();
    let item = task(&alice, "alice", json!({"isShared":false,"description":"previously private"}));
    drain(&alice, &bob).unwrap();
    alice.update_task(&item.id, json!({"isShared":true}), "alice").unwrap();
    drain(&alice, &bob).expect("CHECK: public transition");
    assert_eq!(stored_task(&bob, "bob", &item.id).unwrap().description, "previously private");
});
scenario!(t15_make_private, "共享任务转为私有后旧成员不能再读取", {
    let (alice, bob) = peers();
    let item = task(&alice, "alice", json!({}));
    drain(&alice, &bob).unwrap();
    alice.update_task(&item.id, json!({"isShared":false}), "alice").unwrap();
    drain(&alice, &bob).expect("CHECK: visibility change sync");
    assert!(stored_task(&bob, "bob", &item.id).is_none(), "CHECK: private transition was not delivered");
});
scenario!(t16_concurrent_fields, "两端离线编辑不同字段后合并", {
    let (alice, bob) = peers();
    let item = task(&alice, "alice", json!({"assigneeId":"bob"}));
    drain(&alice, &bob).unwrap();
    alice.update_task(&item.id, json!({"title":"new title"}), "alice").unwrap();
    bob.update_task(&item.id, json!({"dueDate":"2035-08-02"}), "bob").unwrap();
    drain(&alice, &bob).expect("CHECK: forward merge");
    drain(&bob, &alice).expect("CHECK: reverse merge");
    for (db, who) in [(&alice, "alice"), (&bob, "bob")] {
        let actual = stored_task(db, who, &item.id).unwrap();
        assert_eq!(actual.title, "new title", "CHECK: independent title disappeared");
        assert_eq!(actual.due_date.as_deref(), Some("2035-08-02"), "CHECK: independent due date disappeared");
    }
});
scenario!(t25_legacy_revoke_task_share, "升级后补传旧版本已经跳过的共享撤回", {
    let (alice, bob) = peers();
    let item = task(&alice, "alice", json!({"isShared":false,"sharedWith":["bob"]}));
    drain(&alice, &bob).unwrap();
    alice.update_task(&item.id, json!({"sharedWith":[], "title":"private edit"}), "alice").unwrap();
    alice.conn.execute(
        "UPDATE sync_operations SET payload_json=json_remove(payload_json,'$._previousReaders','$._accessFields')
         WHERE entity_type='task' AND entity_id=? AND action='update'",
        [&item.id],
    ).unwrap();
    let sent = alice.lan_page("bob", None, bob.lan_features().unwrap()).unwrap();
    let retraction = sent.operations.iter().find(|op| op.entity_id == item.id).unwrap();
    assert_eq!(retraction.payload["_accessRetraction"], true);
    assert!(retraction.payload.get("title").is_none());
    drain(&alice, &bob).unwrap();
    assert!(stored_task(&bob, "bob", &item.id).is_none());
});
scenario!(t26_restore_task_access_recovers_full_updates, "恢复共享时补齐撤回期间隐藏的字段", {
    let (alice, bob) = peers();
    let charlie = third(&alice, &bob);
    let item = task(&alice, "alice", json!({"isShared":false,"sharedWith":["bob","charlie"]}));
    drain(&alice, &bob).unwrap();
    alice.update_task(&item.id, json!({"sharedWith":["charlie"], "title":"changed while private"}), "alice").unwrap();
    drain(&alice, &bob).unwrap();
    assert!(stored_task(&bob, "bob", &item.id).is_none());
    alice.update_task(&item.id, json!({"sharedWith":["bob","charlie"]}), "alice").unwrap();
    drain(&alice, &bob).unwrap();
    let restored = stored_task(&bob, "bob", &item.id).unwrap();
    assert_eq!(restored.title, "changed while private");
    assert!(restored.shared_with.iter().any(|user| user == "charlie"));
    assert!(stored_task(&charlie, "charlie", &item.id).is_none());
});
scenario!(t17_concurrent_same_field, "两端离线编辑同一标题后选择同一结果", {
    let (alice, bob) = peers();
    let item = task(&alice, "alice", json!({"assigneeId":"bob"}));
    drain(&alice, &bob).unwrap();
    alice.update_task(&item.id, json!({"title":"left"}), "alice").unwrap();
    bob.update_task(&item.id, json!({"title":"right"}), "bob").unwrap();
    drain(&bob, &alice).expect("CHECK: reverse merge");
    drain(&alice, &bob).expect("CHECK: forward merge");
    let read = |db, who| stored_task(db, who, &item.id).unwrap().title;
    assert_eq!(read(&alice, "alice"), read(&bob, "bob"), "CHECK: divergent winner");
});
scenario!(t18_default_personal_state, "受派人使用对端没有的个人默认状态，双方聊天仍同步", {
    super::super::assignee_personal_state_does_not_block_bidirectional_sync();
});
scenario!(t19_custom_personal_state, "受派人使用自定义个人状态，对端按可用分组回退", {
    let (alice, bob) = peers();
    let item = task(&alice, "alice", json!({"assigneeId":"bob"}));
    drain(&alice, &bob).unwrap();
    let custom = bob.create_state(json!({"name":"Audit review","group":"started"}), "bob").unwrap();
    bob.update_task(&item.id, json!({"stateId":custom.id}), "bob").unwrap();
    message(&bob, "state-tail", "bob", Some("alice"), None, json!({}));
    drain(&bob, &alice).expect("CHECK: missing state does not stall");
    assert_eq!(stored_task(&alice, "alice", &item.id).unwrap().state_group.as_deref(), Some("started"));
    assert!(stored_message(&alice, "state-tail").is_some());
});
scenario!(t20_assignment_notice, "指派通知只进入被指派人的数据库", {
    let (alice, bob) = peers();
    let charlie = third(&alice, &bob);
    let item = task(&alice, "alice", json!({"assigneeId":"bob"}));
    drain(&alice, &bob).expect("CHECK: assignment plus task");
    drain(&alice, &charlie).expect("CHECK: other workspace member can continue");
    let count = |db: &Database| -> i64 {
        db.conn.query_row("SELECT count(*) FROM task_assignment_notifications WHERE json_extract(payload_json,'$.taskId')=?",
            [&item.id], |r| r.get(0)).unwrap()
    };
    assert_eq!(count(&bob), 1);
    assert_eq!(count(&charlie), 0);
});
scenario!(t21_task_comment, "离线创建任务评论后补传", {
    let (alice, bob) = peers();
    let item = task(&alice, "alice", json!({"assigneeId":"bob"}));
    drain(&alice, &bob).unwrap();
    let comment = bob.create_task_comment(&item.id, "synced comment", "bob").unwrap();
    drain(&bob, &alice).expect("CHECK: comment sync");
    let count: i64 = alice.conn.query_row("SELECT count(*) FROM task_comments WHERE id=? AND deleted=0", [&comment.id], |r| r.get(0)).unwrap();
    assert_eq!(count, 1);
});
scenario!(t22_comment_update_delete, "离线修改后删除评论，远端不保留旧评论", {
    let (alice, bob) = peers();
    let item = task(&alice, "alice", json!({"assigneeId":"bob"}));
    let comment = alice.create_task_comment(&item.id, "original", "alice").unwrap();
    drain(&alice, &bob).unwrap();
    alice.update_task_comment(&comment.id, "updated", "alice").unwrap();
    alice.delete_task_comment(&comment.id, "alice").unwrap();
    drain(&alice, &bob).expect("CHECK: comment update and deletion");
    let row: (i64, String) = bob.conn.query_row("SELECT deleted,json_extract(payload_json,'$.content') FROM task_comments WHERE id=?",
        [&comment.id], |r| Ok((r.get(0)?, r.get(1)?))).unwrap();
    assert_eq!(row, (1, "updated".into()));
});
scenario!(t23_parent_trash_detach, "主任务移入回收站时两端都解除子任务关系", {
    let (alice, bob) = peers();
    let parent = task(&alice, "alice", json!({}));
    let child = task(&alice, "alice", json!({"parentTaskId":parent.id}));
    drain(&alice, &bob).unwrap();
    alice.trash_task(&parent.id, "alice", false, None).unwrap();
    drain(&alice, &bob).expect("CHECK: detach child and move parent to trash");
    assert!(stored_task(&bob, "bob", &parent.id).is_none());
    assert!(stored_task(&bob, "bob", &child.id).unwrap().parent_task_id.is_none());
});
scenario!(t24_trash_family, "主任务与子任务一起删除，整组跨端同步", {
    let (alice, bob) = peers();
    let parent = task(&alice, "alice", json!({}));
    let child = task(&alice, "alice", json!({"parentTaskId":parent.id}));
    drain(&alice, &bob).unwrap();
    alice.trash_task(&parent.id, "alice", true, None).unwrap();
    drain(&alice, &bob).expect("CHECK: family trash");
    assert!(stored_task(&bob, "bob", &parent.id).is_none());
    assert!(stored_task(&bob, "bob", &child.id).is_none());
});
