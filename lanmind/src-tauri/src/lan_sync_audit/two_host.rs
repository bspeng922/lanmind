// Two-host acceptance fixture. Run the two roles through a loopback-only SSH
// forward. Only synthetic identities, in-memory databases and disposable data.
use super::*;
use crate::workspace_membership::MembershipPacket;
use std::io::{Read, Write};

fn exchange_fixture<T: serde::Serialize + serde::de::DeserializeOwned>(
    socket: &mut TcpStream,
    local: &T,
) -> T {
    let body = serde_json::to_vec(local).unwrap();
    socket
        .write_all(&(body.len() as u32).to_be_bytes())
        .unwrap();
    socket.write_all(&body).unwrap();
    let mut len = [0; 4];
    socket.read_exact(&mut len).unwrap();
    let size = u32::from_be_bytes(len) as usize;
    assert!(size <= 128 * 1024);
    let mut raw = vec![0; size];
    socket.read_exact(&mut raw).unwrap();
    serde_json::from_slice(&raw).unwrap()
}

#[test]
#[ignore = "requires a second host and an explicit loopback forward"]
fn two_host_acceptance() {
    let role = std::env::var("LANMIND_QA_ROLE").unwrap();
    let owner = match role.as_str() {
        "owner" => true,
        "member" => false,
        _ => panic!("invalid role"),
    };
    let port = std::env::var("LANMIND_QA_PORT")
        .unwrap()
        .parse::<u16>()
        .unwrap();
    let addr = (std::net::Ipv4Addr::LOCALHOST, port);
    let listener = (!owner).then(|| TcpListener::bind(addr).unwrap());
    let socket = || {
        let stream = if let Some(listener) = &listener {
            listener.set_nonblocking(true).unwrap();
            let start = std::time::Instant::now();
            loop {
                match listener.accept() {
                    Ok((s, _)) => break s,
                    Err(e)
                        if e.kind() == std::io::ErrorKind::WouldBlock
                            && start.elapsed() < Duration::from_secs(75) =>
                    {
                        std::thread::sleep(Duration::from_millis(20))
                    }
                    Err(e) => panic!("QA accept: {e}"),
                }
            }
        } else {
            TcpStream::connect(addr).unwrap()
        };
        stream.set_nonblocking(false).unwrap();
        stream
            .set_read_timeout(Some(Duration::from_secs(45)))
            .unwrap();
        stream
            .set_write_timeout(Some(Duration::from_secs(45)))
            .unwrap();
        stream
    };
    let (me, other) = if owner {
        ("alice", "bob")
    } else {
        ("bob", "alice")
    };
    let db = database(me);
    let mut control = socket();
    let local = db
        .users()
        .unwrap()
        .into_iter()
        .find(|u| u.id == me)
        .unwrap();
    let (remote, (sign, enc)) =
        exchange_fixture(&mut control, &(local, db.device_public_keys().unwrap()));
    assert_eq!(remote.id, other);
    db.upsert_user(&remote).unwrap();
    db.remember_device_keys(other, &sign, &enc).unwrap();
    let db = Mutex::new(db);
    let workspace = if owner {
        Some(db.lock().unwrap().workspace_context().unwrap().workspace_id)
    } else {
        None
    };
    let workspace = exchange_fixture(&mut control, &workspace)
        .or(workspace)
        .unwrap();
    let mut first_grant = None;
    let mut membership = |control: &mut TcpStream, grant: bool| {
        let db = db.lock().unwrap();
        let packet: Option<MembershipPacket> = owner.then(|| {
            db.review_workspace_membership(other, grant, grant.then_some("member"), me)
                .unwrap();
            db.membership_packets_for(other).unwrap().remove(0)
        });
        let incoming = exchange_fixture(control, &packet);
        if !owner {
            let old = db.workspace_context().unwrap().workspace_id;
            let incoming = incoming.unwrap();
            let work = db.receive_membership_packet(&incoming).unwrap();
            if grant && first_grant.is_none() {
                first_grant = Some(incoming);
            }
            if grant {
                if let Some(work) = work {
                    assert_eq!(work.id, workspace);
                }
                db.switch_workspace(&workspace, me).unwrap();
            } else {
                assert!(db.switch_workspace(&old, me).is_err());
                let _ = db.receive_membership_packet(first_grant.as_ref().unwrap());
                assert!(db.switch_workspace(&workspace, me).is_err());
            }
        }
        exchange_fixture(control, &grant)
    };
    assert!(membership(&mut control, true));
    let sync = || {
        let mut stream = socket();
        let key =
            crate::network::derive_workspace_key(&db.lock().unwrap().workspace_token().unwrap());
        let stopped = AtomicBool::new(false);
        let ep = endpoint(&db, &stopped, &key);
        let count = std::cell::Cell::new(0);
        let receive = |ops: Vec<SyncOperation>| count.set(count.get() + ops.len());
        if owner {
            initiate(stream, &ep, other, receive).unwrap();
        } else {
            let WireMessage::SyncHello { hello } = frame::receive(&mut stream, &key).unwrap()
            else {
                panic!("sync hello")
            };
            respond(stream, &ep, hello, receive).unwrap();
        }
        count.get()
    };
    let mine = task(
        &db.lock().unwrap(),
        me,
        json!({"assigneeId":other,"title":me}),
    );
    let theirs = exchange_fixture(&mut control, &mine.id);
    message(
        &db.lock().unwrap(),
        me,
        me,
        Some(other),
        None,
        json!({"content":me.repeat(PAGE_BYTES/2)}),
    );
    projects::wiki(&db.lock().unwrap(), me, me, None, None);
    assert!(sync() >= 3);
    {
        let db = db.lock().unwrap();
        assert_eq!(stored_task(&db, me, &theirs).unwrap().title, other);
        assert_eq!(
            stored_message(&db, other).unwrap().content,
            other.repeat(PAGE_BYTES / 2)
        );
        assert!(db.wiki_page(other, me).is_ok());
    }
    assert_eq!(sync(), 0);
    // Both devices move their own document while disconnected.
    {
        let db = db.lock().unwrap();
        let mut page = db.wiki_page(me, me).unwrap();
        page["parentId"] = json!(other);
        db.save_wiki_changes(
            &json!({"changes":[{"document":page,"expectedVersion":page["version"]}]}),
            me,
        )
        .unwrap();
    }
    exchange_fixture(&mut control, &true);
    sync();
    {
        let db = db.lock().unwrap();
        assert!(db.wiki_page("alice", me).unwrap()["parentId"].is_null());
        assert_eq!(db.wiki_page("bob", me).unwrap()["parentId"], "alice");
    }
    assert_eq!(sync(), 0);
    assert!(!membership(&mut control, false));
    if owner {
        message(&db.lock().unwrap(), "offline", me, None, None, json!({}));
    }
    assert!(membership(&mut control, true));
    sync();
    assert!(stored_message(&db.lock().unwrap(), "offline").is_some());
    assert_eq!(sync(), 0);
}
