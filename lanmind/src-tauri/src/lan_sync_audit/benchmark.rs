use super::*;
use std::time::Instant;

#[derive(Clone, Copy)]
struct Load {
    name: &'static str,
    warm: usize,
    left: usize,
    right: usize,
    image: usize,
    mixed: bool,
    repeats: usize,
}

const LOADS: &[Load] = &[
    Load { name:"idle", warm:256, left:0, right:0, image:0, mixed:false, repeats:12 },
    Load { name:"single_over_1000", warm:1000, left:1, right:0, image:0, mixed:false, repeats:12 },
    Load { name:"cold_mixed_100", warm:0, left:100, right:0, image:0, mixed:true, repeats:5 },
    Load { name:"cold_mixed_1000", warm:0, left:1000, right:0, image:0, mixed:true, repeats:5 },
    Load { name:"cold_mixed_5000", warm:0, left:5000, right:0, image:0, mixed:true, repeats:5 },
    Load { name:"catchup_500_each", warm:1000, left:500, right:500, image:0, mixed:false, repeats:5 },
    Load { name:"one_inline_image_4mib", warm:0, left:1, right:0, image:4*1024*1024, mixed:false, repeats:5 },
];

fn load_data(db: &Database, sender: &str, receiver: &str, prefix: &str,
             count: usize, image: usize, mixed: bool) -> usize {
    let image_body = (image != 0).then(|| format!("data:image/png;base64,{}", "R".repeat(image)));
    let mut bytes = 0;
    db.workspace_transaction("bench_seed",||{
        for n in 0..count {
            let id = format!("{prefix}-{n}");
            if mixed && n % 5 == 0 {
                task(db, sender, json!({"title":id,"description":"Checklist\n".repeat(30)}));
            } else if mixed && n % 5 == 1 {
                message(db, &id, sender, Some(receiver), None,
                    json!({"type":"image","content":format!("data:image/png;base64,{}","R".repeat(64*1024))}));
            } else if let Some(body) = image_body.as_ref() {
                message(db, &id, sender, Some(receiver), None, json!({"type":"image","content":body}));
            } else {
                message(db,&id,sender,Some(receiver),None,json!({"content":"LanMind conversation text. ".repeat(9)}));
            }
        }
        Ok(())
    }).unwrap();
    // Count actual JSON payloads rather than a rough input-body size.
    let who = db.current_user_id().unwrap();
    let accumulated: i64 = db.conn.query_row(
        "SELECT COALESCE(SUM(length(CAST(payload_json AS BLOB))),0) FROM sync_operations
         WHERE workspace_id=active_workspace_id() AND node_id=? AND
         (entity_type='chat_message' AND entity_id LIKE ? OR entity_type='task' AND json_extract(payload_json,'$.title') LIKE ?)",
        params![who,format!("{prefix}-%"),format!("{prefix}-%")], |row|row.get(0)
    ).unwrap();
    bytes += accumulated as usize;
    bytes
}

fn fixture(path: &Path, user_id: &str, seed: &str) -> Database {
    use base64::{engine::general_purpose::STANDARD, Engine};
    use ed25519_dalek::SigningKey;
    use x25519_dalek::{PublicKey, StaticSecret};

    let db = Database::open(path).expect("create benchmark database");
    let mut user = db.users().unwrap().remove(0);
    for id in ["alice","bob"] {
        user.id = id.into();
        user.username = id.into();
        user.device_id = id.into();
        db.upsert_user(&user).unwrap();
    }
    db.set_current_user(user_id).unwrap();
    db.install_workspace_membership().unwrap();
    let ws_id = format!("ws-bench-{}", &seed[..20]);
    let token = format!("lanmind-benchmark-{seed}");
    let time = "2026-12-01T10:00:00Z";
    db.conn.execute(
        "INSERT INTO workspaces(id,name,slug,timezone,owner_id,created_at,updated_at) VALUES(?,'LAN benchmark','lan-benchmark','UTC','alice',?,?)",
        params![ws_id,time,time],
    ).unwrap();
    db.conn.execute("INSERT INTO workspace_credentials VALUES(?,?)",params![ws_id,token]).unwrap();
    for (id,role) in [("alice","owner"),("bob","member")] {
        db.conn.execute("INSERT INTO workspace_members VALUES(?,?,?,'member',?,?,?)",
            params![ws_id,id,role,time,time,"alice"]).unwrap();
        let signing: [u8;32] = Sha256::digest(format!("{seed}:{id}:sign")).into();
        let encryption: [u8;32] = Sha256::digest(format!("{seed}:{id}:encrypt")).into();
        if id == user_id {
            let dir=path.parent().unwrap();
            db.conn.execute("UPDATE workspace_device_keys SET signing_secret=?,encryption_secret=? WHERE user_id=?",
                params![
                    crate::local_password::protect(&STANDARD.encode(signing),dir).unwrap(),
                    crate::local_password::protect(&STANDARD.encode(encryption),dir).unwrap(),
                    id
                ]).unwrap();
        } else {
            db.remember_device_keys(id,&STANDARD.encode(SigningKey::from_bytes(&signing).verifying_key().to_bytes()),
                &STANDARD.encode(PublicKey::from(&StaticSecret::from(encryption)).to_bytes())).unwrap();
        }
    }
    db.switch_workspace(&ws_id,user_id).unwrap();
    // Verify a file-backed WAL store is in use on each endpoint.
    assert_eq!(db.conn.pragma_query_value(None,"journal_mode",|row|row.get::<_,String>(0)).unwrap(),"wal");
    db
}

fn accept_bench(listener: &TcpListener) -> TcpStream {
    let stop=Instant::now()+Duration::from_secs(180);
    loop {
        match listener.accept() {
            Ok((stream,_)) => { stream.set_nonblocking(false).unwrap(); return stream; }
            Err(err) if err.kind()==std::io::ErrorKind::WouldBlock && Instant::now()<stop => {
                std::thread::sleep(Duration::from_micros(200));
            }
            Err(err) => panic!("benchmark accept failed: {err}"),
        }
    }
}

fn server_cycle(stream: &mut TcpStream, remote: &Mutex<Database>, key: &[u8;32]) -> usize {
    stream.set_write_timeout(Some(Duration::from_secs(5))).unwrap();
    stream.write_all(&[1]).unwrap();
    let stopped=AtomicBool::new(false);
    let ep=endpoint(remote,&stopped,key);
    let WireMessage::SyncHello {hello}=frame::receive(stream,key).unwrap() else { panic!("expected sync hello") };
    let count=std::cell::Cell::new(0);
    respond(stream.try_clone().unwrap(),&ep,hello,|ops|count.set(count.get()+ops.len())).unwrap();
    count.get()
}

fn client_cycle(address: SocketAddr, local: &Mutex<Database>, key: &[u8;32]) -> (usize,Instant) {
    let mut stream=TcpStream::connect_timeout(&address,Duration::from_secs(5)).unwrap();
    stream.set_read_timeout(Some(Duration::from_secs(180))).unwrap();
    let mut ready=[0u8;1];
    stream.read_exact(&mut ready).unwrap();
    assert_eq!(ready,[1]);
    let begin=Instant::now();
    let stopped=AtomicBool::new(false);
    let ep=endpoint(local,&stopped,key);
    let count=std::cell::Cell::new(0);
    initiate(stream,&ep,"bob",|ops|count.set(count.get()+ops.len())).unwrap();
    (count.get(),begin)
}

fn sample_plan() -> impl Iterator<Item=(Load,usize)> {
    LOADS.iter().flat_map(|load|(0..load.repeats).map(move|run|(*load,run)))
}

fn count_indexed(db:&Database, prefix:&str) -> usize {
    db.conn.query_row(
        "SELECT COUNT(*) FROM sync_operations WHERE workspace_id=active_workspace_id() AND
        (entity_type='chat_message' AND entity_id LIKE ? OR entity_type='task' AND json_extract(payload_json,'$.title') LIKE ?)",
        params![format!("{prefix}-%"),format!("{prefix}-%")], |r|r.get(0)
    ).unwrap()
}

fn finished_from(local:&Mutex<Database>, peer:&str) -> bool {
    let db=local.lock().unwrap();
    db.lan_cursor(&db.current_user_id().unwrap(),peer).unwrap()
        .is_some_and(|cursor| cursor.value.through==0)
}

fn bench_server(listener: TcpListener, seed:&str) {
    let host=std::env::consts::OS;
    let directory=tempfile::tempdir().unwrap();
    listener.set_nonblocking(true).unwrap();
    for (load,rep) in sample_plan() {
        let db = Mutex::new(fixture(&directory.path().join(format!("bob-{}-{rep}.sqlite",load.name)), "bob", seed));
        let key = crate::network::derive_workspace_key(&db.lock().unwrap().workspace_token().unwrap());
        if load.warm != 0 {
            let mut socket=accept_bench(&listener);
            assert_eq!(server_cycle(&mut socket,&db,&key),load.warm);
        }
        let own_bytes=load_data(&db.lock().unwrap(),"bob","alice","right",load.right,0,false);
        let mut got=0;
        let mut connect_count=0;
        loop {
            let mut socket=accept_bench(&listener);
            got+=server_cycle(&mut socket,&db,&key);
            connect_count+=1;
            let completed=finished_from(&db,"alice") && got>=load.left;
            // These test-only confirmation bytes are outside the product protocol and timer.
            // They keep the driver aligned with a bounded multi-connection catch-up.
            let report=serde_json::to_vec(&json!({"done":completed,"bytes":own_bytes,"new":got,"host":host})).unwrap();
            assert!(report.len()<255);
            socket.write_all(&[report.len() as u8]).unwrap();
            socket.write_all(&report).unwrap();
            if completed { break; }
            assert!(connect_count<10);
        }
        assert_eq!(got,load.left,"replica applied unexpected number of records");
        assert_eq!(count_indexed(&db.lock().unwrap(),"left"),load.left);
    }
}

fn measure(address:SocketAddr, seed:&str, route:&str) {
    let directory=tempfile::tempdir().unwrap();
    for (load,rep) in sample_plan() {
        let db=Mutex::new(fixture(&directory.path().join(format!("alice-{}-{rep}.sqlite",load.name)),"alice",seed));
        let key=crate::network::derive_workspace_key(&db.lock().unwrap().workspace_token().unwrap());
        if load.warm != 0 {
            load_data(&db.lock().unwrap(),"alice","bob","warm",load.warm,0,false);
            assert_eq!(client_cycle(address,&db,&key).0,0);
        }
        let left_bytes=load_data(&db.lock().unwrap(),"alice","bob","left",load.left,load.image,load.mixed);
        let mut received=0;
        let mut connects=0;
        let mut elapsed=Duration::ZERO;
        let result=loop {
            let mut socket=TcpStream::connect_timeout(&address,Duration::from_secs(5)).unwrap();
            socket.set_read_timeout(Some(Duration::from_secs(180))).unwrap();
            let mut ready=[0u8;1];
            socket.read_exact(&mut ready).unwrap();
            let stopped=AtomicBool::new(false);
            let ep=endpoint(&db,&stopped,&key);
            let count=std::cell::Cell::new(0);
            let begin=Instant::now();
            initiate(socket.try_clone().unwrap(),&ep,"bob",|ops|count.set(count.get()+ops.len())).unwrap();
            elapsed+=begin.elapsed();
            received+=count.get();
            connects+=1;
            socket.set_read_timeout(Some(Duration::from_secs(15))).unwrap();
            let mut size=[0u8;1];
            socket.read_exact(&mut size).unwrap();
            let mut body=vec![0u8;size[0] as usize];
            socket.read_exact(&mut body).unwrap();
            let report:Value=serde_json::from_slice(&body).unwrap();
            if report["done"]==true && received>=load.right && finished_from(&db,"bob") {
                break report;
            }
            assert!(connects<10 && report["done"]!=true,"benchmark sessions became misaligned");
        };
        assert_eq!(result["new"],load.left);
        assert_eq!(received,load.right);
        assert_eq!(count_indexed(&db.lock().unwrap(),"right"),load.right);
        println!("BASELINE {}",json!({
            "workload":load.name,"sample":rep+1,"route":route,"from":std::env::consts::OS,"to":result["host"],
            "build":if cfg!(debug_assertions) {"debug"} else {"optimized"},
            "active_us":elapsed.as_micros() as u64,"records":load.left+load.right,
            "payload_bytes":left_bytes+result["bytes"].as_u64().unwrap() as usize,"sessions":connects,
        }));
    }
}

#[test]
#[ignore = "run explicitly for the performance baseline"]
fn benchmark() {
    let Ok(mode)=std::env::var("LANMIND_AUDIT_BENCH") else { return };
    let seed=std::env::var("LANMIND_AUDIT_SEED").unwrap_or_else(|_|Uuid::new_v4().simple().to_string());
    let address=std::env::var("LANMIND_AUDIT_ADDRESS").unwrap_or_else(|_|"127.0.0.1:0".into());
    match mode.as_str() {
        "serve"=>{
            let socket=TcpListener::bind(&address).unwrap();
            println!("BASELINE_LISTENING {}",socket.local_addr().unwrap());
            bench_server(socket,&seed);
        },
        "connect"=>measure(address.parse().unwrap(),&seed,"physical-lan"),
        "loopback"=>{
            let socket=TcpListener::bind(&address).unwrap();
            let actual=socket.local_addr().unwrap();
            std::thread::scope(|scope| {
                scope.spawn(||bench_server(socket,&seed));
                measure(actual,&seed,"loopback");
            });
        }
        _=>panic!("unknown audit benchmark mode"),
    }
}
