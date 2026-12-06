use super::*;

fn message_payload(extra: Value, to: Option<&str>) {
    let (alice, bob) = peers();
    let expected = message(&alice, "audit-payload", "alice", to, None, extra);
    drain(&alice, &bob).expect("CHECK: message delivered");
    let actual = stored_message(&bob, "audit-payload").expect("CHECK: stored on recipient");
    assert_eq!(serde_json::to_value(actual).unwrap(), serde_json::to_value(expected).unwrap(), "CHECK: metadata changed");
}

fn announcement(db: &Database, group: &ChatGroup) -> crate::models::GroupAnnouncement {
    db.save_group_announcement(json!({
        "groupId":group.id,"title":"Audit notice","content":"The date has changed",
        "authorId":"alice","authorName":"Alice","createdAt":"2026-12-01T10:00:00Z"
    }), "alice").expect("fixture: publish announcement")
}

scenario!(c01_direct_unicode, "私聊中文、emoji 和换行", {
    message_payload(json!({"content":"消息 📎\n跨平台换行"}), Some("bob"));
});
scenario!(c02_broadcast, "工作区广播跨端同步", {
    message_payload(json!({"content":"Broadcast"}), None);
});
scenario!(c03_quote, "引用回复完整同步原引用信息", {
    message_payload(json!({"content":"Quoted","replyTo":{"id":"msg-original","senderName":"Alice","content":"Original"}}), Some("bob"));
});
scenario!(c04_mentions, "消息中的提及列表不丢失", {
    message_payload(json!({"content":"@Bob","mentions":["bob"]}), Some("bob"));
});
scenario!(c05_image_payload, "内联 PNG 聊天图片跨端保留完整数据", {
    message_payload(json!({"type":"image","content":"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/0ioAAAAASUVORK5CYII="}), Some("bob"));
});
scenario!(c06_file_offer_metadata, "聊天文件名、大小和文件链接跨端保留", {
    message_payload(json!({"type":"file","content":"File","fileName":"会议纪要 12 月.pdf","fileSize":"17 MB","fileUrl":"lanmind-file://audit-node/file-1"}), Some("bob"));
});
scenario!(c07_private_recipient, "第三个工作区成员收不到双人私聊", {
    let (alice, bob) = peers();
    let charlie = third(&alice, &bob);
    message(&alice, "private", "alice", Some("bob"), None, json!({}));
    drain(&alice, &bob).unwrap();
    drain(&alice, &charlie).unwrap();
    assert!(stored_message(&bob, "private").is_some());
    assert!(stored_message(&charlie, "private").is_none(), "CHECK: private conversation leaked");
});
scenario!(c08_group_member, "群成员在同一批中先收到群再收到消息", {
    let (alice, bob) = peers();
    let g = group(&alice, &["bob"], None);
    message(&alice, "member-message", "alice", None, Some(&g.id), json!({}));
    drain(&alice, &bob).expect("CHECK: group and message feed");
    assert!(bob.chat_groups_for_user("bob").unwrap().iter().any(|it| it.id == g.id));
    assert!(stored_message(&bob, "member-message").is_some());
});
scenario!(c09_private_group, "未加入群组的工作区成员看不到群和历史", {
    let (alice, bob) = peers();
    let g = group(&alice, &[], None);
    message(&alice, "group-secret", "alice", None, Some(&g.id), json!({}));
    drain(&alice, &bob).expect("CHECK: private group filtering");
    assert!(bob.chat_groups().unwrap().iter().all(|it| it.id != g.id));
    assert!(stored_message(&bob, "group-secret").is_none());
});
scenario!(c10_join_backfill, "新加入群组的成员可补拉此前跳过的群历史", {
    let (alice, bob) = peers();
    let g = group(&alice, &[], None);
    message(&alice, "pre-join", "alice", None, Some(&g.id), json!({}));
    drain(&alice, &bob).unwrap();
    assert!(stored_message(&bob, "pre-join").is_none());
    alice.update_chat_group_members(&g.id, vec!["alice".into(),"bob".into()], None, "alice").unwrap();
    drain(&alice, &bob).expect("CHECK: membership change replay");
    assert!(stored_message(&bob, "pre-join").is_some(), "CHECK: message from before joining did not arrive");
});
scenario!(c11_remove_does_not_receive_new, "移出群组后看不到新消息", {
    let (alice, bob) = peers();
    let g = group(&alice, &["bob"], None);
    drain(&alice, &bob).unwrap();
    alice.update_chat_group_members(&g.id, vec!["alice".into()], None, "alice").unwrap();
    message(&alice, "post-removal", "alice", None, Some(&g.id), json!({}));
    drain(&alice, &bob).expect("CHECK: group revocation");
    assert!(!bob.chat_groups_for_user("bob").unwrap().iter().any(|it| it.id == g.id));
    assert!(stored_message(&bob, "post-removal").is_none());
});
scenario!(c12_group_deleted, "群创建者解散群后其他成员移除群", {
    let (alice, bob) = peers();
    let g = group(&alice, &["bob"], None);
    drain(&alice, &bob).unwrap();
    alice.delete_chat_group(&g.id, "alice").unwrap();
    drain(&alice, &bob).expect("CHECK: group tombstone sync");
    assert!(!bob.chat_groups_for_user("bob").unwrap().iter().any(|it| it.id == g.id));
});
scenario!(c13_announcement_create, "成员离线错过群公告后收到公告", {
    let (alice, bob) = peers();
    let g = group(&alice, &["bob"], None);
    let notice = announcement(&alice, &g);
    drain(&alice, &bob).expect("CHECK: announcement and group sync");
    assert!(bob.group_announcements(&g.id).unwrap().iter().any(|it| it.id == notice.id && it.title == notice.title));
});
scenario!(c14_announcement_pin, "群公告置顶变化跨端同步", {
    let (alice, bob) = peers();
    let g = group(&alice, &["bob"], None);
    let notice = announcement(&alice, &g);
    drain(&alice, &bob).unwrap();
    alice.pin_group_announcement(&notice.id, true, "alice").unwrap();
    drain(&alice, &bob).expect("CHECK: notice pin sync");
    assert!(bob.group_announcements(&g.id).unwrap().iter().any(|it| it.id == notice.id && it.pinned));
});
scenario!(c15_announcement_delete, "群公告撤下后成员端同步移除", {
    let (alice, bob) = peers();
    let g = group(&alice, &["bob"], None);
    let notice = announcement(&alice, &g);
    drain(&alice, &bob).unwrap();
    alice.delete_group_announcement(&notice.id, "alice").unwrap();
    drain(&alice, &bob).expect("CHECK: announcement deletion sync");
    assert!(bob.group_announcements(&g.id).unwrap().is_empty());
});
scenario!(c16_direct_read_receipt, "接收人已读后发送端收到回执", {
    let (alice, bob) = peers();
    let msg = message(&alice, "read-receipt", "alice", Some("bob"), None, json!({}));
    drain(&alice, &bob).unwrap();
    bob.mark_chat_messages_read(&[msg.id], "bob").unwrap();
    drain(&bob, &alice).expect("CHECK: direct message receipt");
    assert!(stored_message(&alice, "read-receipt").unwrap().read_by.contains(&"bob".into()));
});
scenario!(c17_group_read_receipt, "群消息已读不会被回传的创建操作覆盖", {
    let (alice, bob) = peers();
    let g = group(&alice, &["bob"], None);
    let msg = message(&alice, "group-receipt", "alice", None, Some(&g.id), json!({}));
    drain(&alice, &bob).unwrap();
    bob.mark_chat_messages_read(&[msg.id], "bob").unwrap();
    drain(&bob, &alice).expect("CHECK: group receipt sync");
    drain(&alice, &bob).unwrap();
    for db in [&alice, &bob] {
        assert!(stored_message(db, "group-receipt").unwrap().read_by.contains(&"bob".into()));
    }
});
scenario!(c18_chat_cleanup_and_new_messages, "本地清除聊天记录后，仍可接收新消息", {
    let (alice, bob) = peers();
    message(&alice, "old-cleanup", "alice", Some("bob"), None, json!({}));
    drain(&alice, &bob).unwrap();
    let ctx = bob.workspace_context().unwrap();
    let options: ClearDataOptions = serde_json::from_value(json!({"chat":true})).unwrap();
    bob.clear_local_data(&options, &ctx.workspace_id, "bob").unwrap();
    message(&alice, "new-after-cleanup", "alice", Some("bob"), None, json!({}));
    drain(&alice, &bob).expect("CHECK: new messages after local clear");
    assert!(stored_message(&bob, "old-cleanup").is_none());
    assert!(stored_message(&bob, "new-after-cleanup").is_some());
});
