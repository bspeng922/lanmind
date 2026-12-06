use super::*;
use std::io::ErrorKind;
use std::net::Shutdown;

pub(super) fn wire_at(address: SocketAddr, local: &Mutex<Database>, remote: &Mutex<Database>)
    -> (Result<usize,String>, Result<usize,String>)
{
    let listener = TcpListener::bind(address).unwrap();
    let address = listener.local_addr().unwrap();
    let key = crate::network::derive_workspace_key(&local.lock().unwrap().workspace_token().unwrap());
    let stopped = AtomicBool::new(false);
    let le = endpoint(local, &stopped, &key);
    let re = endpoint(remote, &stopped, &key);
    let target = re.context.user_id.clone();
    std::thread::scope(|scope| {
        let server = scope.spawn(move || -> Result<usize,String> {
            let (mut stream,_) = listener.accept().map_err(|e|e.to_string())?;
            let WireMessage::SyncHello {hello} = frame::receive(&mut stream,&key)? else {
                return Err("expected sync hello".into());
            };
            let count = std::cell::Cell::new(0);
            respond(stream,&re,hello,|ops|count.set(count.get()+ops.len()))?;
            Ok(count.get())
        });
        let count = std::cell::Cell::new(0);
        let result = initiate(TcpStream::connect(address).unwrap(),&le,&target,|ops|count.set(count.get()+ops.len()));
        (result.map(|_|count.get()),server.join().unwrap())
    })
}

pub(super) fn wire(local: &Mutex<Database>, remote: &Mutex<Database>) -> (usize,usize) {
    let (left,right) = wire_at("127.0.0.1:0".parse().unwrap(),local,remote);
    (left.expect("CHECK: initiator session"),right.expect("CHECK: responder session"))
}

fn paired() -> (Mutex<Database>,Mutex<Database>) {
    let (alice,bob)=peers();
    (Mutex::new(alice),Mutex::new(bob))
}

scenario!(n01_both_directions, "真实 TCP 会话一次交换双方离线消息", {
    let (alice,bob)=paired();
    wire(&alice,&bob);
    message(&alice.lock().unwrap(),"left","alice",Some("bob"),None,json!({}));
    message(&bob.lock().unwrap(),"right","bob",Some("alice"),None,json!({}));
    assert_eq!(wire(&alice,&bob),(1,1));
    assert!(stored_message(&alice.lock().unwrap(),"right").is_some());
    assert!(stored_message(&bob.lock().unwrap(),"left").is_some());
});
scenario!(n02_empty_reconnect, "无增量定时连接不会重复应用记录", {
    let (alice,bob)=paired();
    message(&alice.lock().unwrap(),"old","alice",Some("bob"),None,json!({}));
    wire(&alice,&bob);
    for _ in 0..3 { assert_eq!(wire(&alice,&bob),(0,0)); }
});
scenario!(n03_disconnect_before_handshake, "握手前连接中断，下次连接可恢复", {
    let (alice,bob)=paired();
    let socket = TcpListener::bind("127.0.0.1:0").unwrap();
    let client = TcpStream::connect(socket.local_addr().unwrap()).unwrap();
    let (mut inbound,_) = socket.accept().unwrap();
    client.shutdown(Shutdown::Both).unwrap();
    assert!(frame::read(&mut inbound).is_err());
    assert!(cursor(&alice.lock().unwrap(),&bob.lock().unwrap()).is_none());
    message(&alice.lock().unwrap(),"after-close","alice",Some("bob"),None,json!({}));
    wire(&alice,&bob);
    assert!(stored_message(&bob.lock().unwrap(),"after-close").is_some());
});
scenario!(n04_socket_refused_then_available, "对端暂未监听，恢复监听后会话可补传", {
    let (alice,bob)=paired();
    let socket = TcpListener::bind("127.0.0.1:0").unwrap();
    let address=socket.local_addr().unwrap();
    drop(socket);
    let failure = TcpStream::connect_timeout(&address,Duration::from_millis(250)).unwrap_err();
    assert!(matches!(failure.kind(), ErrorKind::ConnectionRefused | ErrorKind::TimedOut));
    message(&alice.lock().unwrap(),"after-refuse","alice",Some("bob"),None,json!({}));
    let (a,b)=wire_at(address,&alice,&bob);
    assert!(a.is_ok() && b.is_ok());
    assert!(stored_message(&bob.lock().unwrap(),"after-refuse").is_some());
});
scenario!(n05_lost_ack, "已提交页面的确认包丢失，重连不丢数据或重复应用", {
    super::super::committed_page_survives_a_lost_acknowledgement();
});
scenario!(n06_many_rounds, "离线积压超过单次会话 32 轮，下一轮连接继续追赶", {
    let (alice,bob)=paired();
    wire(&alice,&bob);
    let count = MAX_ROUNDS as usize * PAGE_OPERATIONS+3;
    {
        let db=alice.lock().unwrap();
        db.workspace_transaction("audit_batch",||{
            for n in 0..count { message(&db,&format!("many-{n}"),"alice",Some("bob"),None,json!({})); }
            Ok(())
        }).unwrap();
    }
    assert_eq!(wire(&alice,&bob).1,count-3);
    assert!(cursor(&alice.lock().unwrap(),&bob.lock().unwrap()).unwrap().value.through>0);
    assert_eq!(wire(&alice,&bob).1,3);
    assert_eq!(cursor(&alice.lock().unwrap(),&bob.lock().unwrap()).unwrap().value.through,0);
});
scenario!(n07_multiple_tcp_fragments, "大聊天图片分多个 TCP 数据帧后重组", {
    let (alice,bob)=paired();
    let data="R".repeat(PAGE_BYTES*2+61);
    message(&alice.lock().unwrap(),"fragmented","alice",Some("bob"),None,json!({"type":"image","content":data}));
    wire(&alice,&bob);
    assert_eq!(stored_message(&bob.lock().unwrap(),"fragmented").unwrap().content,data);
});
scenario!(n08_task_and_chat_mixed, "接收端停用聊天时同一会话继续同步任务", {
    let (alice,bob)=paired();
    bob.lock().unwrap().set_feature_enabled("chat",false).unwrap();
    let entry=task(&alice.lock().unwrap(),"alice",json!({"assigneeId":"bob"}));
    message(&alice.lock().unwrap(),"disabled-on-wire","alice",Some("bob"),None,json!({}));
    wire(&alice,&bob);
    assert!(stored_task(&bob.lock().unwrap(),"bob",&entry.id).is_some());
    assert!(stored_message(&bob.lock().unwrap(),"disabled-on-wire").is_none());
    bob.lock().unwrap().set_feature_enabled("chat",true).unwrap();
    wire(&alice,&bob);
    assert!(stored_message(&bob.lock().unwrap(),"disabled-on-wire").is_some());
});
scenario!(n09_no_cross_workspace, "不同工作区的 TCP 会话不会推进业务游标", {
    let (alice,bob)=paired();
    {
        let db=bob.lock().unwrap();
        let work=db.create_workspace("Isolated",None,None,"bob").unwrap();
        db.switch_workspace(&work.id,"bob").unwrap();
    }
    // Reject before network I/O using the same endpoint check used by connect().
    let key=[0u8;32];
    let stopped=AtomicBool::new(false);
    let ep=endpoint(&bob,&stopped,&key);
    assert!(ep.database("alice").is_err());
    assert!(cursor(&alice.lock().unwrap(),&bob.lock().unwrap()).is_none());
});
scenario!(n10_stale_workspace_context, "切换工作区后旧连接不能再写入新工作区", {
    let (alice,_)=paired();
    let key=[0u8;32];
    let stopped=AtomicBool::new(false);
    let ep=endpoint(&alice,&stopped,&key);
    {
        let db=alice.lock().unwrap();
        let work=db.create_workspace("Next",None,None,"alice").unwrap();
        db.switch_workspace(&work.id,"alice").unwrap();
    }
    assert!(ep.database("bob").is_err());
});
scenario!(n11_stopped_runtime, "旧网络运行时停止后，仍在运行的传输拒绝写入", {
    let (alice,_)=paired();
    let key=[0u8;32];
    let stopped=AtomicBool::new(false);
    let ep=endpoint(&alice,&stopped,&key);
    assert!(ep.database("bob").is_ok());
    stopped.store(true,Ordering::Release);
    assert!(ep.database("bob").is_err());
});
scenario!(n12_peer_in_flight_releases, "同一设备连接去重，失败退出后允许重试", {
    let peers=Arc::new(Mutex::new(std::collections::HashSet::new()));
    let flight=PeerFlight::begin(&peers,"bob").unwrap();
    assert!(PeerFlight::begin(&peers,"bob").is_none());
    assert!(PeerFlight::begin(&peers,"charlie").is_some());
    drop(flight);
    assert!(PeerFlight::begin(&peers,"bob").is_some());
});
scenario!(n13_identity_rotation, "保留用户名但设备密钥变化，旧签名身份被拒绝", {
    let (alice,_)=paired();
    let replacement=database("bob");
    let (sign,enc)=replacement.device_public_keys().unwrap();
    assert!(alice.lock().unwrap().remember_device_keys("bob",&sign,&enc).is_err());
});
scenario!(n14_relay_third_peer, "原发送端不参与第二次会话，第二台设备把广播转给第三台", {
    let (alice,bob)=peers();
    let charlie=third(&alice,&bob);
    let (alice,bob,charlie)=(Mutex::new(alice),Mutex::new(bob),Mutex::new(charlie));
    message(&alice.lock().unwrap(),"relayed","alice",None,None,json!({}));
    wire(&alice,&bob);
    wire(&bob,&charlie);
    assert!(stored_message(&charlie.lock().unwrap(),"relayed").is_some());
});
scenario!(n15_relay_no_private_disclosure, "中继不会把双人私聊转给第三台", {
    let (alice,bob)=peers();
    let charlie=third(&alice,&bob);
    let (alice,bob,charlie)=(Mutex::new(alice),Mutex::new(bob),Mutex::new(charlie));
    message(&alice.lock().unwrap(),"no-relay-private","alice",Some("bob"),None,json!({}));
    wire(&alice,&bob);
    wire(&bob,&charlie);
    assert!(stored_message(&charlie.lock().unwrap(),"no-relay-private").is_none());
});
scenario!(n16_online_access_changes_between_pages, "两次 TCP 会话间发生访问权限变化，旧历史按最新权限回放", {
    super::super::loopback_replays_a_private_project_after_permission_changes();
});
