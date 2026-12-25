use super::*;
use super::projects::{remove_wiki, wiki};

scenario!(o01_task_update_before_create, "任务编辑先于创建到达时，稍后正确补应用", {
    let (alice,bob) = peers();
    let item = task(&alice,"alice",json!({}));
    alice.update_task(&item.id,json!({"title":"after"}),"alice").unwrap();
    assert_eq!(apply(&bob,"alice",1,vec![record(&alice,&item.id,"update")]).unwrap(),0);
    assert_eq!(pending(&bob,"tasks"),1);
    apply(&bob,"alice",2,vec![record(&alice,&item.id,"create")]).expect("CHECK: delayed task create");
    assert_eq!(stored_task(&bob,"bob",&item.id).unwrap().title,"after");
    assert_eq!(pending(&bob,"tasks"),0);
});
scenario!(o02_project_update_before_create, "项目更新先于项目创建，补到后应用更新", {
    let (alice,bob)=peers();
    let p=project(&alice,&["bob"],&[]);
    alice.update_project(&p.id,json!({"name":"after"}),"alice").unwrap();
    assert_eq!(apply(&bob,"alice",1,vec![record(&alice,&p.id,"update")]).unwrap(),0);
    assert_eq!(pending(&bob,"projects"),1);
    apply(&bob,"alice",2,vec![record(&alice,&p.id,"create")]).expect("CHECK: late project create");
    assert_eq!(bob.projects(None).unwrap().into_iter().find(|it| it.id==p.id).unwrap().name,"after");
});
scenario!(o03_child_before_shared_parent, "子任务先于共享主任务到达，补到后恢复关系", {
    let (alice,bob)=peers();
    let parent=task(&alice,"alice",json!({}));
    let child=task(&alice,"alice",json!({"parentTaskId":parent.id}));
    apply(&bob,"alice",1,vec![record(&alice,&child.id,"create")]).unwrap();
    assert_eq!(pending(&bob,"tasks"),1);
    apply(&bob,"alice",2,vec![record(&alice,&parent.id,"create")]).expect("CHECK: late parent");
    assert_eq!(stored_task(&bob,"bob",&child.id).unwrap().parent_task_id.as_deref(),Some(parent.id.as_str()));
});
scenario!(o04_child_link_private_parent, "把已同步的任务改成私有主任务的子项仍允许后续消息", {
    let (alice,bob)=peers();
    let child=task(&alice,"alice",json!({"assigneeId":"bob"}));
    drain(&alice,&bob).unwrap();
    let parent=task(&alice,"alice",json!({"isShared":false}));
    alice.update_task(&child.id,json!({"parentTaskId":parent.id}),"alice").unwrap();
    message(&alice,"after-private-link","alice",Some("bob"),None,json!({}));
    drain(&alice,&bob).expect("CHECK: private parent link blocks unrelated messages");
    assert!(stored_task(&bob,"bob",&parent.id).is_none());
    assert!(stored_message(&bob,"after-private-link").is_some());
});
scenario!(o05_new_child_private_parent, "私有主任务下新建的受派子任务仍交付给受派人", {
    let (alice,bob)=peers();
    let parent=task(&alice,"alice",json!({"isShared":false}));
    let child=task(&alice,"alice",json!({"assigneeId":"bob","parentTaskId":parent.id,"isShared":false}));
    drain(&alice,&bob).expect("CHECK: private parent does not prevent the feed");
    assert!(stored_task(&bob,"bob",&parent.id).is_none());
    assert!(stored_task(&bob,"bob",&child.id).is_some(),"CHECK: assigned child is stuck waiting for inaccessible parent");
});
scenario!(o06_read_before_message, "原消息晚到后补应用已读回执", {
    let (alice,bob)=peers();
    message(&alice,"early-receipt","alice",Some("bob"),None,json!({}));
    drain(&alice,&bob).unwrap();
    bob.mark_chat_messages_read(&["early-receipt".into()],"bob").unwrap();
    alice.conn.execute("DELETE FROM chat_messages WHERE id='early-receipt'",[]).unwrap();
    let read=record(&bob,"early-receipt","read");
    assert_eq!(apply(&alice,"bob",1,vec![read]).unwrap(),0);
    assert_eq!(pending(&alice,"chat_messages"),1);
    // Use the original create from a fresh feed without the prior deduplication marker.
    let create=record(&bob,"early-receipt","create");
    alice.conn.execute("DELETE FROM sync_operations WHERE id=?",[&create.id]).unwrap();
    apply(&alice,"bob",2,vec![create]).expect("CHECK: delayed original message");
    apply(&alice,"bob",3,vec![]).unwrap();
    assert!(stored_message(&alice,"early-receipt").unwrap().read_by.contains(&"bob".into()),"CHECK: read receipt remains unapplied");
});
scenario!(o07_group_message_before_group, "群消息先于群信息时等到群建立再应用", {
    let (alice,bob)=peers();
    let g=group(&alice,&["bob"],None);
    message(&alice,"early-group","alice",None,Some(&g.id),json!({}));
    assert_eq!(apply(&bob,"alice",1,vec![record(&alice,"early-group","create")]).unwrap(),0);
    assert_eq!(pending(&bob,"chat_groups"),1);
    apply(&bob,"alice",2,vec![record(&alice,&g.id,"create")]).expect("CHECK: late group create");
    assert!(stored_message(&bob,"early-group").is_some());
});
scenario!(o08_comment_before_task, "任务评论先到，等任务创建后显示", {
    let (alice,bob)=peers();
    let item=task(&alice,"alice",json!({}));
    let c=alice.create_task_comment(&item.id,"before task","alice").unwrap();
    assert_eq!(apply(&bob,"alice",1,vec![record(&alice,&c.id,"create")]).unwrap(),0);
    assert_eq!(pending(&bob,"tasks"),1);
    apply(&bob,"alice",2,vec![record(&alice,&item.id,"create")]).expect("CHECK: comment dependency available");
    assert_eq!(pending(&bob,"tasks"),0);
});
scenario!(o09_comment_edit_before_create, "评论编辑先到，创建补齐后显示最新内容", {
    let (alice,bob)=peers();
    let item=task(&alice,"alice",json!({}));
    let c=alice.create_task_comment(&item.id,"old","alice").unwrap();
    apply(&bob,"alice",1,vec![record(&alice,&item.id,"create")]).unwrap();
    alice.update_task_comment(&c.id,"latest","alice").unwrap();
    assert_eq!(apply(&bob,"alice",2,vec![record(&alice,&c.id,"update")]).unwrap(),0);
    apply(&bob,"alice",3,vec![record(&alice,&c.id,"create")]).expect("CHECK: comment update unblocked");
    let s: String=bob.conn.query_row("SELECT json_extract(payload_json,'$.content') FROM task_comments WHERE id=?",
        [&c.id],|r|r.get(0)).unwrap();
    assert_eq!(s,"latest");
});
scenario!(o10_wiki_child_before_parent, "Wiki 子页早到，补到父页后追平", {
    let (alice,bob)=peers();
    wiki(&alice,"alice","parent",None,None);
    wiki(&alice,"alice","child",Some("parent"),None);
    assert_eq!(apply(&bob,"alice",1,vec![record(&alice,"child","create")]).unwrap(),0);
    apply(&bob,"alice",2,vec![record(&alice,"parent","create")]).expect("CHECK: stage then apply child");
    assert!(bob.wiki_page("child","bob").is_ok());
});
scenario!(o11_wiki_concurrent_parent_deleted, "另一端已删除 Wiki 父页时离线子页不堵塞聊天", {
    let (alice,bob)=peers();
    let parent=wiki(&alice,"alice","parent",None,None);
    drain(&alice,&bob).unwrap();
    drain(&bob,&alice).unwrap();
    wiki(&bob,"bob","child",Some("parent"),None);
    remove_wiki(&alice,"alice",&parent);
    message(&bob,"after-wiki-conflict","bob",Some("alice"),None,json!({}));
    drain(&bob,&alice).expect("CHECK: Wiki parent conflict blocks unrelated messages");
    assert!(stored_message(&alice,"after-wiki-conflict").is_some());
});
scenario!(o12_offline_admin_demoted, "项目管理员离线编辑后被降权，旧冲突不阻塞聊天", {
    let (alice,bob)=peers();
    let p=project(&alice,&["bob"],&["bob"]);
    drain(&alice,&bob).unwrap();
    drain(&bob,&alice).unwrap();
    bob.update_project(&p.id,json!({"description":"offline edit"}),"bob").unwrap();
    alice.update_project(&p.id,json!({"admins":["alice"]}),"alice").unwrap();
    message(&bob,"after-project-conflict","bob",Some("alice"),None,json!({}));
    drain(&bob,&alice).expect("CHECK: rejected project edit blocks later chat");
    assert!(stored_message(&alice,"after-project-conflict").is_some());
});
scenario!(o13_concurrent_reassignment_and_trash, "一端改派，一端离线删除，后续记录应可通过", {
    let (alice,bob)=peers();
    let item=task(&alice,"alice",json!({"assigneeId":"bob","isShared":false}));
    drain(&alice,&bob).unwrap();
    drain(&bob,&alice).unwrap();
    bob.trash_task(&item.id,"bob",false,None).unwrap();
    alice.update_task(&item.id,json!({"assigneeId":"alice"}),"alice").unwrap();
    message(&bob,"after-task-conflict","bob",Some("alice"),None,json!({}));
    drain(&bob,&alice).expect("CHECK: task trash permission conflict blocks chat");
    assert!(stored_message(&alice,"after-task-conflict").is_some());
});
scenario!(o14_retry_same_page, "重复提交同一同步页不生成重复行", {
    let (alice,bob)=peers();
    message(&alice,"once","alice",Some("bob"),None,json!({}));
    let item=record(&alice,"once","create");
    assert_eq!(apply(&bob,"alice",1,vec![item.clone()]).unwrap(),1);
    assert_eq!(apply(&bob,"alice",1,vec![item]).unwrap(),0);
    let count:i64=bob.conn.query_row("SELECT count(*) FROM chat_messages WHERE id='once'",[],|r|r.get(0)).unwrap();
    assert_eq!(count,1);
});
scenario!(o15_newer_task_edit_then_old, "较晚版本先到，旧版本不能覆盖最新任务标题", {
    let (alice,bob)=peers();
    let item=task(&alice,"alice",json!({}));
    let create=record(&alice,&item.id,"create");
    alice.update_task(&item.id,json!({"title":"stale"}),"alice").unwrap();
    let old=record(&alice,&item.id,"update");
    alice.update_task(&item.id,json!({"title":"latest"}),"alice").unwrap();
    let new=alice.sync_operations(0).unwrap().0.into_iter()
        .filter(|op|op.entity_id==item.id && op.action=="update").max_by_key(|op|op.version).unwrap();
    apply(&bob,"alice",1,vec![create,new,old]).expect("CHECK: out of order task edits");
    assert_eq!(stored_task(&bob,"bob",&item.id).unwrap().title,"latest");
});
scenario!(o16_workspace_mismatch_keeps_cursor, "工作区与记录归属不符时事务回滚且上次游标保留", {
    let (alice,bob)=peers();
    message(&alice,"outside","alice",Some("bob"),None,json!({}));
    message(&alice,"same-txn","alice",Some("bob"),None,json!({}));
    let good=record(&alice,"same-txn","create");
    let mut bad=record(&alice,"outside","create");
    bad.workspace_id=Some("other-workspace".into());
    apply(&bob,"alice",10,vec![]).unwrap();
    assert!(apply(&bob,"alice",11,vec![good,bad]).is_err());
    assert!(stored_message(&bob,"same-txn").is_none());
    assert_eq!(cursor(&alice,&bob).unwrap().value.after,10);
});

scenario!(o17_rejection_isolated_from_valid_items, "不可接受的单项只记录拒绝原因，后续消息正常提交", {
    let (alice,bob)=peers();
    message(&alice,"bad-author","alice",Some("bob"),None,json!({}));
    message(&alice,"same-page","alice",Some("bob"),None,json!({}));
    let mut bad=record(&alice,"bad-author","create");
    bad.payload["senderId"]=json!("bob");
    let id = bad.id.clone();
    assert_eq!(apply(&bob,"alice",12,vec![bad,record(&alice,"same-page","create")]).unwrap(),1);
    assert_eq!(cursor(&alice,&bob).unwrap().value.after,12);
    assert!(stored_message(&bob,"same-page").is_some());
    assert!(stored_message(&bob,"bad-author").is_none());
    let reason:String=bob.conn.query_row("SELECT reason FROM lan_sync_rejections WHERE operation_id=?",[&id], |r|r.get(0)).unwrap();
    assert_eq!(reason,"message_identity");
    assert!(!bob.sync_operations(0).unwrap().0.iter().any(|op|op.id==id));
});
scenario!(o18_storage_error_keeps_cursor, "落库失败回滚同页操作及游标", {
    let (alice,bob)=peers();
    apply(&bob,"alice",1,vec![]).unwrap();
    message(&alice,"before-error","alice",Some("bob"),None,json!({}));
    message(&alice,"write-error","alice",Some("bob"),None,json!({}));
    bob.conn.execute_batch("CREATE TEMP TRIGGER fail_message BEFORE INSERT ON chat_messages WHEN NEW.id='write-error' BEGIN SELECT RAISE(ABORT,'storage unavailable'); END;").unwrap();
    assert!(apply(&bob,"alice",2,vec![record(&alice,"before-error","create"),record(&alice,"write-error","create")]).is_err());
    assert_eq!(cursor(&alice,&bob).unwrap().value.after,1);
    assert!(stored_message(&bob,"before-error").is_none());
});

scenario!(o19_concurrent_wiki_moves_converge_and_recover, "并发移动成环收敛，后续移出后恢复被折叠的父级", {
    let (alice,bob)=peers();
    for id in ["a","b","c"] { wiki(&alice,"alice",id,None,None); }
    drain(&alice,&bob).unwrap();
    let change=|db:&Database,user:&str,id:&str,parent:Option<&str>| {
        let mut doc=db.wiki_page(id,user).unwrap();
        doc["parentId"]=json!(parent);
        db.save_wiki_changes(&json!({"changes":[{"document":doc,"expectedVersion":doc["version"]}]}),user).unwrap();
    };
    change(&alice,"alice","a",Some("b"));
    change(&bob,"bob","b",Some("a"));
    drain(&alice,&bob).unwrap(); drain(&bob,&alice).unwrap();
    for (db,user) in [(&alice,"alice"),(&bob,"bob")] {
        assert!(db.wiki_page("a",user).unwrap()["parentId"].is_null());
        assert_eq!(db.wiki_page("b",user).unwrap()["parentId"],"a");
    }
    change(&bob,"bob","b",Some("c"));
    drain(&bob,&alice).unwrap();
    for (db,user) in [(&alice,"alice"),(&bob,"bob")] {
        assert_eq!(db.wiki_page("a",user).unwrap()["parentId"],"b");
        assert_eq!(db.wiki_page("b",user).unwrap()["parentId"],"c");
    }
});
