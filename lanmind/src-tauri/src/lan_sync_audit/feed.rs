use super::*;

fn backlog(count: usize, visible: bool, bytes: usize, minimum_pages: usize) {
    let (alice, bob) = peers();
    drain(&alice, &bob).expect("fixture: initial membership feed");
    let content = "x".repeat(bytes);
    let before = cursor(&alice, &bob).unwrap().value.after;
    for n in 0..count {
        let id = format!("msg-page-{n}");
        if visible {
            message(&alice, &id, "alice", Some("bob"), None, json!({"content":content}));
        } else {
            task(&alice, "alice", json!({"title":id, "isShared":false}));
        }
    }
    let result = drain(&alice, &bob);
    let (pages, _) = result.expect("CHECK: backlog pages complete");
    assert!(pages >= minimum_pages, "CHECK: only {pages} pages");
    let end = cursor(&alice, &bob).unwrap().value;
    assert_eq!(end.through, 0, "CHECK: no incomplete snapshot");
    assert_eq!(end.after > before, count > 0, "CHECK: cursor reflects new records");
    for n in 0..count {
        let id = format!("msg-page-{n}");
        if visible {
            assert_eq!(stored_message(&bob, &id).unwrap().content, content, "CHECK: payload {n}");
        } else {
            assert!(!bob.tasks(Some("bob")).unwrap().iter().any(|row| row.title == id), "CHECK: private task disclosed");
        }
    }
    assert_eq!(drain(&alice, &bob).unwrap(), (1, 0), "CHECK: retry creates no duplicates");
}

scenario!(f01_empty, "空增量返回并保持已完成游标", { backlog(0, true, 4, 1); });
scenario!(f02_single, "离线期间只有一条消息时补传", { backlog(1, true, 4, 1); });
scenario!(f03_before_page_limit, "积压 127 条消息", { backlog(127, true, 4, 1); });
scenario!(f04_exact_page_limit, "积压恰好 128 条消息", { backlog(128, true, 4, 1); });
scenario!(f05_over_page_limit, "积压 129 条跨页消息", { backlog(129, true, 4, 2); });
scenario!(f06_two_pages, "积压恰好两页共 256 条消息", { backlog(256, true, 4, 2); });
scenario!(f07_three_pages, "跨两页边界后只剩一条消息", { backlog(257, true, 4, 3); });
scenario!(f08_invisible_page, "整页记录都因权限而不可见时仍推进游标", { backlog(128, false, 0, 1); });
scenario!(f09_invisible_then_page, "跨页的私有积压不阻断分页", { backlog(257, false, 0, 3); });
scenario!(f10_byte_boundary, "两条各 600 KiB 的消息触发按字节拆页", { backlog(2, true, 600 * 1024, 2); });
scenario!(f11_large_first_record, "超过普通页上限的单条记录后仍继续分页", { backlog(2, true, PAGE_BYTES + 1, 2); });
scenario!(f12_filtered_prefix, "128 条私有任务之后的公开消息可到达", {
    let (alice, bob) = peers();
    drain(&alice, &bob).unwrap();
    for i in 0..128 { task(&alice, "alice", json!({"title":format!("Private {i}"),"isShared":false})); }
    message(&alice, "tail", "alice", Some("bob"), None, json!({}));
    drain(&alice, &bob).expect("CHECK: filtered prefix completed");
    assert!(stored_message(&bob, "tail").is_some(), "CHECK: visible tail received");
});
scenario!(f13_arrival_mid_snapshot, "分页中途加入新记录，完成旧快照后继续接收", {
    let (alice, bob) = peers();
    drain(&alice, &bob).unwrap();
    for i in 0..130 { message(&alice, &format!("before-{i}"), "alice", Some("bob"), None, json!({})); }
    assert!(!pull(&alice, &bob).unwrap().0);
    message(&alice, "during", "alice", Some("bob"), None, json!({}));
    assert!(pull(&alice, &bob).unwrap().0);
    assert!(stored_message(&bob, "during").is_none());
    drain(&alice, &bob).expect("CHECK: next snapshot");
    assert!(stored_message(&bob, "during").is_some(), "CHECK: no skipped post-snapshot record");
});
scenario!(f14_gap_at_end_of_snapshot, "发送端清空已选中的剩余记录后游标越过空洞", {
    let (alice, bob) = peers();
    drain(&alice, &bob).unwrap();
    for i in 0..130 { message(&alice, &format!("hole-{i}"), "alice", Some("bob"), None, json!({})); }
    assert!(!pull(&alice, &bob).unwrap().0);
    let mid = cursor(&alice, &bob).unwrap().value;
    alice.conn.execute(
        "DELETE FROM sync_operations WHERE id IN (SELECT operation_id FROM lan_sync_sequence WHERE sequence>?)",
        [mid.after],
    ).unwrap();
    assert_eq!(drain(&alice, &bob).expect("CHECK: advance over empty snapshot tail"), (1, 0));
    message(&alice, "after-hole", "alice", Some("bob"), None, json!({}));
    drain(&alice, &bob).unwrap();
    assert!(stored_message(&bob, "after-hole").is_some(), "CHECK: new record after hole");
});
scenario!(f15_sender_feed_reset, "发送端日志身份变化，接收方重新建立游标", {
    let (alice, bob) = peers();
    drain(&alice, &bob).unwrap();
    let original = cursor(&alice, &bob).unwrap().value.log_id;
    alice.conn.execute("UPDATE lan_sync_identity SET id='audit-new-identity'", []).unwrap();
    message(&alice, "reset", "alice", Some("bob"), None, json!({}));
    drain(&alice, &bob).expect("CHECK: accept feed identity change");
    assert_ne!(cursor(&alice, &bob).unwrap().value.log_id, original);
    assert!(stored_message(&bob, "reset").is_some());
});
scenario!(f16_ahead_cursor_after_rollback, "旧数据库恢复后，超前游标应恢复到有效范围", {
    let (alice, bob) = peers();
    drain(&alice, &bob).unwrap();
    let mut old = cursor(&alice, &bob).unwrap();
    old.value.after += 500;
    bob.conn.execute("UPDATE lan_sync_cursors SET cursor_json=?", [serde_json::to_string(&old).unwrap()]).unwrap();
    message(&alice, "after-restore", "alice", Some("bob"), None, json!({}));
    drain(&alice, &bob).expect("CHECK: resumed feed after restore");
    assert!(stored_message(&bob, "after-restore").is_some(), "CHECK: restored database silently suppressed new message");
});
scenario!(f17_sender_reenables_chat, "发送端停用再启用聊天，积压消息重新可见", {
    let (alice, bob) = peers();
    message(&alice, "feature-resume", "alice", Some("bob"), None, json!({}));
    alice.set_feature_enabled("chat", false).unwrap();
    drain(&alice, &bob).unwrap();
    assert!(stored_message(&bob, "feature-resume").is_none());
    alice.set_feature_enabled("chat", true).unwrap();
    drain(&alice, &bob).expect("CHECK: sender feature reset");
    assert!(stored_message(&bob, "feature-resume").is_some());
});
scenario!(f18_receiver_reenables_chat, "接收端停用再启用聊天，补拉之前跳过的消息", {
    let (alice, bob) = peers();
    bob.set_feature_enabled("chat", false).unwrap();
    message(&alice, "disabled", "alice", Some("bob"), None, json!({}));
    drain(&alice, &bob).unwrap();
    assert!(stored_message(&bob, "disabled").is_none());
    bob.set_feature_enabled("chat", true).unwrap();
    drain(&alice, &bob).expect("CHECK: receiver feature reset");
    assert!(stored_message(&bob, "disabled").is_some());
});
