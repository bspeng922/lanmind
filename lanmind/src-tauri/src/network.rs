//! Serverless LAN transport.
//!
//! UDP broadcast/multicast discovers peers; short-lived TCP connections carry
//! encrypted operation batches and resumable file chunks within one workspace.
//! Public discovery never carries business records or workspace credentials.

use crate::db::Database;
use tauri::Manager;
use crate::models::{ChatGroup, ChatMessage, FileOffer, GroupAnnouncement};
use crate::models::{NetworkStatus, PeerInfo, SyncOperation};
use base64::Engine as _;
use chacha20poly1305::{
    aead::{Aead, KeyInit},
    ChaCha20Poly1305, Key, Nonce,
};
use if_addrs::{IfAddr, Ifv4Addr};
use rand::RngCore;
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::fs::{File, OpenOptions};
use std::io::{BufReader, ErrorKind, Read, Seek, SeekFrom, Write};
use std::net::{IpAddr, Ipv4Addr, SocketAddr, TcpListener, TcpStream, UdpSocket};
use std::path::Path;
use std::sync::mpsc::{sync_channel, Receiver, SyncSender};
use std::sync::{Arc, Mutex};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::thread;
use std::time::{Duration, Instant, SystemTime};
use tauri::{AppHandle, Emitter};
use uuid::Uuid;

#[path = "shared_files.rs"]
pub(crate) mod shared_files;
#[path = "network_frame.rs"]
mod frame;
#[path = "network_sync.rs"]
mod sync;
#[path = "plugins/lan_sessions.rs"]
pub(crate) mod plugin_sessions;

const DISCOVERY_PORT: u16 = 45991;
const DISCOVERY_MULTICAST_ADDRESS: Ipv4Addr = Ipv4Addr::new(239, 255, 45, 91);
const PROTOCOL_VERSION: u8 = 6;
const CONNECTION_LIMIT: usize = 16;
const PEER_ONLINE_TIMEOUT_SECS: i64 = 10;
const FILE_CHUNK_SIZE: usize = 1024 * 1024;
const FILE_FRAME_OVERHEAD: usize = 12 + 16;
const MAX_CHAT_FILE_SIZE: u64 = 2 * 1024 * 1024 * 1024;

#[derive(Clone)]
pub struct NetworkRuntime {
    pub node_id: String,
    pub device_id: String,
    pub workspace_id: String,
    pub user_id: String,
    workspace_revision: u64,
    pub listening_port: u16,
    pub http_file_port: Arc<std::sync::atomic::AtomicU16>,
    peers: Arc<Mutex<HashMap<String, PeerInfo>>>,
    db: Arc<Mutex<Database>>,
    pub(crate) shares: Arc<shared_files::SharedFiles>,
    app: AppHandle,
    workspace_key: [u8; 32],
    stopped: Arc<std::sync::atomic::AtomicBool>,
    workers: Arc<Mutex<Vec<std::thread::JoinHandle<()>>>>,
    sync_peers: Arc<Mutex<HashSet<String>>>,
    outgoing_sync: Arc<Mutex<HashMap<String, Option<SocketAddr>>>>,
    failed_sync_addresses: Arc<Mutex<HashMap<SocketAddr, Instant>>>,
    sync_wake: SyncSender<()>,
    discovery_packet: Arc<Mutex<Vec<u8>>>,
    initial_sync_complete: Arc<std::sync::atomic::AtomicBool>,
    membership_recipients: Arc<Mutex<HashSet<String>>>,
    plugin_sessions: Arc<Mutex<plugin_sessions::Rooms>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct DiscoveryPacket {
    version: u8,
    sent_at: i64,
    workspace_id: String,
    node_id: String,
    #[serde(default)]
    device_id: String,
    user_id: String,
    display_name: String,
    tcp_port: u16,
    #[serde(default)]
    http_file_port: u16,
    #[serde(default)]
    signing_public: String,
    #[serde(default)]
    encryption_public: String,
    #[serde(default)]
    signature: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    plugin_session_signature: String,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    plugin_sessions: Vec<String>,
}

impl DiscoveryPacket {
    fn body(&self) -> Result<Vec<u8>, String> {
        serde_json::to_vec(&(&self.version, self.sent_at, &self.workspace_id, &self.node_id, &self.device_id,
            &self.user_id, &self.display_name, self.tcp_port, self.http_file_port,
            &self.signing_public, &self.encryption_public)).map_err(|e| e.to_string())
    }
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct FileHeader {
    file_name: String,
    size_bytes: u64,
    sha256: String,
    offset: u64,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
enum WireMessage {
    VaultKeyRequest { sender_user_id: String, workspace_id: String, request_id: String, signature: String },
    VaultKeyResponse { request_id: String, info: Option<crate::vault::sharing::PublicInfo> },
    ShareRequest {
        sender_workspace_id: String,
        request: shared_files::ShareRequest,
    },
    ShareResponse {
        value: serde_json::Value,
        error: Option<String>,
    },
    SyncHello { hello: sync::Signed<sync::Hello> },
    TransferHello { hello: sync::Signed<sync::Hello> },
    FileRequest {
        sender_user_id: String,
        sender_workspace_id: String,
        transfer_id: String,
        offset: u64,
    },
}

fn emit_incoming_chat(app: &AppHandle, operation: &SyncOperation, revision: u64) {
    let scoped = |value: serde_json::Value| {
        let mut value = value;
        value["workspaceId"] = serde_json::json!(operation.workspace_id);
        value["workspaceRevision"] = serde_json::json!(revision);
        value
    };
    if operation.entity_type == "chat_message" && operation.action == "create" {
        if let Ok(message) = serde_json::from_value::<ChatMessage>(operation.payload.clone()) {
            let _ = app.emit("chat://message", scoped(serde_json::json!(message)));
        }
    } else if operation.entity_type == "group_announcement"
        && matches!(operation.action.as_str(), "create" | "update")
    {
        if let Ok(announcement) =
            serde_json::from_value::<GroupAnnouncement>(operation.payload.clone())
        {
            // The received event is distinct from the local updated event so
            // the sender does not receive a notification for its own action.
            let _ = app.emit(
                "chat://announcement_updated",
                scoped(serde_json::json!(&announcement)),
            );
            let _ = app.emit(
                "chat://announcement_received",
                scoped(serde_json::json!(announcement)),
            );
        }
    } else if operation.entity_type == "group_announcement" && operation.action == "delete" {
        if let Some(id) = operation.payload.get("id").and_then(|value| value.as_str()) {
            let _ = app.emit("chat://announcement_deleted", id);
        }
    } else if operation.entity_type == "chat_group" && operation.action == "delete" {
        if let Some(id) = operation.payload.get("id").and_then(|value| value.as_str()) {
            let _ = app.emit("chat://group_deleted", id);
        }
    } else if operation.entity_type == "chat_group"
        && matches!(operation.action.as_str(), "create" | "update" | "transfer")
    {
        if let Ok(group) = serde_json::from_value::<ChatGroup>(operation.payload.clone()) {
            let _ = app.emit("chat://group_updated", scoped(serde_json::json!(group)));
        }
    }
}

pub fn start(
    app: AppHandle,
    db: Arc<Mutex<Database>>,
    workspace_id: String,
    workspace_token: String,
    user_id: String,
) -> Result<NetworkRuntime, String> {
    let (context, initial_sync_complete) = {
        let db = db.lock().map_err(|error| error.to_string())?;
        (db.workspace_context()?, db.has_completed_lan_pull(&user_id)?)
    };
    if context.workspace_id != workspace_id || context.user_id != user_id {
        return Err("LAN runtime workspace changed".into());
    }
    let device_id = hostname::get()
        .ok()
        .and_then(|name| name.into_string().ok())
        .unwrap_or_else(|| "desktop".into());
    let node_id = format!("{}@{}", user_id, device_id);
    let listener = TcpListener::bind("0.0.0.0:0").map_err(|e| e.to_string())?;
    let tcp_port = listener.local_addr().map_err(|e| e.to_string())?.port();
    let peers = Arc::new(Mutex::new(HashMap::new()));
    let shares = Arc::new(shared_files::SharedFiles::new(db.clone())?);
    let workspace_key = derive_workspace_key(&workspace_token);
    let (sync_wake, wake_receiver) = sync_channel(1);
    db.lock().map_err(|error| error.to_string())?.lan_wake = Some(sync_wake.clone());
    let runtime = NetworkRuntime {
        node_id: node_id.clone(),
        device_id,
        workspace_id: workspace_id.clone(),
        user_id: user_id.clone(),
        workspace_revision: context.revision,
        listening_port: tcp_port,
        http_file_port: Arc::new(std::sync::atomic::AtomicU16::new(0)),
        peers: peers.clone(),
        db: db.clone(),
        shares: shares.clone(),
        app: app.clone(),
        workspace_key,
        stopped: Arc::new(std::sync::atomic::AtomicBool::new(false)),
        workers: Arc::new(Mutex::new(Vec::new())),
        sync_peers: Arc::new(Mutex::new(HashSet::new())),
        outgoing_sync: Arc::default(),
        failed_sync_addresses: Arc::default(),
        sync_wake,
        discovery_packet: Arc::default(),
        initial_sync_complete: Arc::new(std::sync::atomic::AtomicBool::new(initial_sync_complete)),
        membership_recipients: Arc::new(Mutex::new(HashSet::new())),
        plugin_sessions: Arc::default(),
    };

    let server_db = db.clone();
    let server = runtime.clone();
    let server_worker = thread::spawn(move || {
        let connections = Arc::new(AtomicUsize::new(0));
        while !server.stopped.load(Ordering::Acquire) {
            match listener.accept() {
                Ok((stream, _)) => {
                    if server.stopped.load(Ordering::Acquire) {
                        break;
                    }
                    if connections.fetch_update(Ordering::AcqRel, Ordering::Acquire,
                        |count| (count < CONNECTION_LIMIT).then_some(count + 1)).is_err()
                    {
                        continue;
                    }
                    let permit = ConnectionPermit(connections.clone());
                    let db = server_db.clone();
                    let runtime = server.clone();
                    thread::spawn(move || {
                        let _permit = permit;
                        handle_connection(stream, runtime, db)
                    });
                }
                Err(error) if error.kind() == ErrorKind::Interrupted => continue,
                Err(_) => break,
            }
        }
    });

    let discovery_runtime = runtime.clone();
    let discovery_app = app.clone();
    let discovery_db = db.clone();
    let discovery_worker =
        thread::spawn(move || discovery_loop(discovery_app, discovery_db, discovery_runtime));
    let wake_runtime = runtime.clone();
    let wake_worker = thread::spawn(move || sync_wake_loop(wake_runtime, wake_receiver));
    runtime
        .workers
        .lock()
        .map_err(|e| e.to_string())?
        .extend([server_worker, discovery_worker, wake_worker]);
    Ok(runtime)
}

fn request_sync(runtime: &NetworkRuntime, user: &str, address: SocketAddr) {
    let Ok(mut active) = runtime.outgoing_sync.lock() else { return; };
    if let Some(pending) = active.get_mut(user) {
        *pending = Some(address);
        return;
    }
    if runtime.stopped.load(Ordering::Acquire) || active.len() >= CONNECTION_LIMIT {
        return;
    }
    active.insert(user.to_owned(), None);
    let mut address = address;
    let peer = user.to_owned();
    let runtime = runtime.clone();
    thread::spawn(move || loop {
        let result = sync::connect(runtime.db.clone(), &runtime, &peer, address);
        let Ok(mut active) = runtime.outgoing_sync.lock() else { break; };
        if !runtime.stopped.load(Ordering::Acquire) {
            if let Some(next) = active.get_mut(&peer).and_then(Option::take) {
                if result.is_ok() || next != address {
                    address = next;
                    continue;
                }
            }
        }
        active.remove(&peer);
        break;
    });
}

fn sync_wake_loop(runtime: NetworkRuntime, receiver: Receiver<()>) {
    let sender = UdpSocket::bind("0.0.0.0:0").ok();
    while receiver.recv().is_ok() && !runtime.stopped.load(Ordering::Acquire) {
        let peers = runtime.snapshot().peers;
        let packet = runtime.discovery_packet.lock().ok().map(|packet| packet.clone());
        for peer in peers {
            if peer.workspace_id != runtime.workspace_id || peer.user_id == runtime.user_id {
                continue;
            }
            let Ok(ip) = peer.address.parse::<IpAddr>() else { continue; };
            if runtime.user_id < peer.user_id {
                request_sync(&runtime, &peer.user_id, (ip, peer.port).into());
            } else if let (Some(sender), Some(packet)) = (&sender, &packet) {
                if !packet.is_empty() {
                    let _ = sender.send_to(packet, (ip, DISCOVERY_PORT));
                }
            }
        }
    }
}

struct ConnectionPermit(Arc<AtomicUsize>);
impl Drop for ConnectionPermit {
    fn drop(&mut self) {
        self.0.fetch_sub(1, Ordering::AcqRel);
    }
}

struct PeerFlight {
    peers: Arc<Mutex<HashSet<String>>>,
    user_id: String,
}

#[derive(Clone)]
struct LanInterface {
    address: Ifv4Addr,
    tunnel: bool,
}

impl LanInterface {
    fn priority(&self) -> u8 {
        if self.tunnel { 0 } else if self.address.ip.is_link_local() { 1 } else { 2 }
    }

    fn contains(&self, peer: Ipv4Addr) -> bool {
        if self.address.prefixlen == 0 { return false; }
        let mask = u32::from(self.address.netmask);
        u32::from(self.address.ip) & mask == u32::from(peer) & mask
    }
}

fn lan_interfaces() -> Vec<LanInterface> {
    if_addrs::get_if_addrs().unwrap_or_default().into_iter().filter_map(|interface| {
        if !interface.is_oper_up() || interface.is_loopback() { return None; }
        let name = interface.name.to_ascii_lowercase();
        let tunnel = interface.is_p2p() || ["tun", "tap", "vpn", "tailscale", "zerotier", "clash", "mihomo", "wintun", "wireguard", "vmnet", "vethernet", "virtualbox"]
            .iter().any(|hint| name.contains(hint));
        let IfAddr::V4(address) = interface.addr else { return None; };
        // The benchmarking network is also commonly used for fake IPs by TUN proxies.
        let [first, second, ..] = address.ip.octets();
        if address.ip.is_unspecified() || address.ip.is_multicast() || (first == 198 && matches!(second, 18 | 19)) { return None; }
        Some(LanInterface { address, tunnel })
    }).collect()
}

pub(crate) fn lan_http_hosts() -> Vec<String> {
    let mut hosts = vec!["localhost".into(), Ipv4Addr::LOCALHOST.to_string()];
    hosts.extend(lan_interfaces().into_iter().map(|interface| interface.address.ip.to_string()));
    hosts
}

pub(crate) fn advertised_ipv4(app: &AppHandle) -> Ipv4Addr {
    let peers = app.try_state::<crate::AppState>().and_then(|state| state.network.try_lock().ok().map(|network| {
        network.snapshot().peers.into_iter()
            .filter_map(|peer| peer.address.parse::<Ipv4Addr>().ok()).collect::<Vec<_>>()
    })).unwrap_or_default();
    let default = local_ip_address::local_ip().ok();
    lan_interfaces().into_iter().max_by_key(|interface| (
        interface.priority(),
        peers.iter().filter(|&&peer| interface.contains(peer)).count(),
        default == Some(IpAddr::V4(interface.address.ip)),
        std::cmp::Reverse(interface.address.ip),
    )).map_or(Ipv4Addr::LOCALHOST, |interface| interface.address.ip)
}
impl PeerFlight {
    fn begin(peers: &Arc<Mutex<HashSet<String>>>, user_id: &str) -> Option<Self> {
        let mut active = peers.lock().ok()?;
        if active.len() >= CONNECTION_LIMIT || !active.insert(user_id.to_owned()) {
            return None;
        }
        Some(Self { peers: peers.clone(), user_id: user_id.to_owned() })
    }
}
impl Drop for PeerFlight {
    fn drop(&mut self) {
        if let Ok(mut peers) = self.peers.lock() {
            peers.remove(&self.user_id);
        }
    }
}

fn discovery_loop(app: AppHandle, db: Arc<Mutex<Database>>, runtime: NetworkRuntime) {
    let dissolutions = Arc::new(Mutex::new(HashSet::new()));
    let sender = UdpSocket::bind("0.0.0.0:0").ok();
    if let Some(sender) = &sender {
        let _ = sender.set_broadcast(true);
        let _ = sender.set_multicast_ttl_v4(1);
        let _ = sender.set_multicast_loop_v4(false);
    }
    let mut receiver = None;
    let mut next_announcement = Instant::now();
    let mut interfaces = Vec::new();
    let mut joined = HashSet::new();
    while !runtime.stopped.load(std::sync::atomic::Ordering::Acquire) {
        if Instant::now() >= next_announcement {
            if receiver.is_none() {
                receiver = UdpSocket::bind(("0.0.0.0", DISCOVERY_PORT)).ok();
                if let Some(receiver) = &receiver {
                    let _ = receiver.set_read_timeout(Some(Duration::from_millis(500)));
                    let _ = receiver.join_multicast_v4(&DISCOVERY_MULTICAST_ADDRESS, &Ipv4Addr::UNSPECIFIED);
                }
            }
            interfaces = lan_interfaces();
            if let Some(receiver) = &receiver {
                let active: HashSet<_> = interfaces.iter().map(|interface| interface.address.ip).collect();
                joined.retain(|ip| {
                    if active.contains(ip) { return true; }
                    let _ = receiver.leave_multicast_v4(&DISCOVERY_MULTICAST_ADDRESS, ip);
                    false
                });
                for ip in active.difference(&joined).copied().collect::<Vec<_>>() {
                    if receiver.join_multicast_v4(&DISCOVERY_MULTICAST_ADDRESS, &ip).is_ok() {
                        joined.insert(ip);
                    }
                }
            }
            let display_name = db
                .lock()
                .ok()
                .and_then(|database| database.users().ok())
                .and_then(|users| {
                    users
                        .into_iter()
                        .find(|user| user.id == runtime.user_id)
                        .map(|user| user.nickname)
                })
                .unwrap_or_else(|| runtime.user_id.clone());
            let keys = db.lock().ok().and_then(|db| db.device_public_keys().ok()).unwrap_or_default();
            let mut packet = DiscoveryPacket {
                version: PROTOCOL_VERSION,
                sent_at: chrono::Utc::now().timestamp(),
                workspace_id: runtime.workspace_id.clone(),
                node_id: runtime.node_id.clone(),
                device_id: runtime.device_id.clone(),
                user_id: runtime.user_id.clone(),
                display_name,
                tcp_port: runtime.listening_port,
                http_file_port: runtime
                    .http_file_port
                    .load(std::sync::atomic::Ordering::Relaxed),
                signing_public: keys.0,
                encryption_public: keys.1,
                signature: String::new(),
                plugin_session_signature: String::new(),
                plugin_sessions: Vec::new(),
            };
            let unlocked = app.try_state::<crate::AppState>().is_some_and(|state| {
                state.app_lock.status().is_ok_and(|status| !status.locked)
            });
            if let Ok(database) = db.lock() {
                packet.signature = packet.body().and_then(|body| database.sign_device_message(&body)).unwrap_or_default();
                if unlocked && !packet.signature.is_empty() {
                    packet.plugin_sessions = plugin_sessions::advertisements(&database);
                    if !packet.plugin_sessions.is_empty() {
                        packet.plugin_session_signature = plugin_sessions::discovery_body(&packet.signature, &packet.plugin_sessions)
                            .and_then(|body| database.sign_device_message(&body)).unwrap_or_default();
                    }
                }
            }
            let bytes = serde_json::to_vec(&packet).unwrap_or_default();
            if let Ok(mut cached) = runtime.discovery_packet.lock() {
                cached.clone_from(&bytes);
            }
            // Lifecycle notices also reach peers in other workspaces.
            let notices = db.lock().ok().and_then(|db| db.dissolution_packets().ok()).unwrap_or_default();
            let packets = std::iter::once(bytes).chain(notices.iter().filter_map(|notice| serde_json::to_vec(notice).ok())).collect::<Vec<_>>();
            for interface in &interfaces {
                let Some(broadcast) = interface.address.broadcast else { continue; };
                if let Ok(socket) = UdpSocket::bind((interface.address.ip, 0)) {
                    let _ = socket.set_broadcast(true);
                    for packet in &packets { let _ = socket.send_to(packet, (broadcast, DISCOVERY_PORT)); }
                }
            }
            if let Some(sender) = &sender {
                for packet in &packets {
                    let _ = sender.send_to(packet, (Ipv4Addr::BROADCAST, DISCOVERY_PORT));
                    let _ = sender.send_to(packet, (DISCOVERY_MULTICAST_ADDRESS, DISCOVERY_PORT));
                }
            }
            next_announcement = Instant::now() + Duration::from_secs(3);
        }
        if let Some(receiver) = &receiver {
            let mut buffer = [0u8; 8192];
            if let Ok((length, addr)) = receiver.recv_from(&mut buffer) {
                if let Ok(packet) = serde_json::from_slice::<crate::workspace_dissolution::DissolutionPacket>(&buffer[..length]) {
                    let relevant = db.lock().ok().is_some_and(|db| {
                        !db.workspace_is_dissolved(&packet.workspace_id).unwrap_or(true)
                            && db.conn.query_row("SELECT EXISTS(SELECT 1 FROM workspaces WHERE id=?)", [&packet.workspace_id], |r| r.get::<_, bool>(0)).unwrap_or(false)
                    });
                    if relevant {
                        let Some(flight) = PeerFlight::begin(&dissolutions, &packet.workspace_id) else { continue; };
                        let app = app.clone();
                        // Never stop/join the discovery worker from itself.
                        let _ = thread::Builder::new().spawn(move || {
                            let _guard = flight;
                            let _ = crate::receive_workspace_dissolution(&app, &packet);
                        });
                    }
                    continue;
                }
                if let Ok(peer) = serde_json::from_slice::<DiscoveryPacket>(&buffer[..length]) {
                    if peer.version == PROTOCOL_VERSION && peer.node_id != runtime.node_id {
                        if peer.sent_at.abs_diff(chrono::Utc::now().timestamp()) > 300 || peer.user_id.is_empty()
                            || peer.device_id.is_empty() || peer.node_id != format!("{}@{}",peer.user_id,peer.device_id) {continue;}
                        if peer.body().and_then(|body| crate::workspace_membership::verify(&peer.signing_public, &body, &peer.signature)).is_err() { continue; }
                        let same_workspace = peer.workspace_id == runtime.workspace_id;
                        if runtime.stopped.load(std::sync::atomic::Ordering::Acquire) {
                            break;
                        }
                        let now = chrono::Utc::now();
                        let last_seen = now.to_rfc3339();
                        let priority = |ip: IpAddr| match ip {
                            IpAddr::V4(ip) => interfaces.iter().filter(|interface| interface.contains(ip))
                                .map(LanInterface::priority).max().unwrap_or(0),
                            IpAddr::V6(_) => 0,
                        };
                        let incoming_address: SocketAddr = (addr.ip(), peer.tcp_port).into();
                        let known_peer = runtime.get_peer(&peer.node_id);
                        if known_peer.is_some_and(|current| {
                            let current_ip = current.address.parse::<IpAddr>().ok();
                            current_ip.is_some_and(|ip| {
                                let current_address = (ip, current.port).into();
                                let reachable = |address| !runtime.sync_address_failed(address);
                                ip != addr.ip()
                                    && (reachable(current_address), priority(ip)) >= (reachable(incoming_address), priority(addr.ip()))
                            })
                                && chrono::DateTime::parse_from_rfc3339(&current.last_seen).is_ok_and(|time| {
                                    now.signed_duration_since(time).num_seconds() <= PEER_ONLINE_TIMEOUT_SECS
                                })
                        }) { continue; }
                        if let Ok(database) = db.lock() {
                            if runtime.stopped.load(std::sync::atomic::Ordering::Acquire)
                                || database
                                    .workspace_context()
                                    .map_or(true, |c| c.workspace_id != runtime.workspace_id)
                            {
                                continue;
                            }
                            if database.remember_device_keys(&peer.user_id, &peer.signing_public, &peer.encryption_public).is_err() { continue; }
                            let device_id = if peer.device_id.trim().is_empty() {
                                &peer.node_id
                            } else {
                                &peer.device_id
                            };
                            let _ = database.remember_lan_user(
                                &peer.user_id,
                                device_id,
                                &peer.display_name,
                                &addr.ip().to_string(),
                                &last_seen,
                            );
                        }
                        let peer_info = PeerInfo {
                            workspace_id: peer.workspace_id.clone(),
                            plugin_sessions: plugin_sessions::verified_advertisements(
                                &peer.signing_public, &peer.signature, &peer.plugin_session_signature, peer.plugin_sessions,
                            ),
                            device_id: peer.node_id.clone(),
                            user_id: peer.user_id.clone(),
                            display_name: peer.display_name.clone(),
                            address: addr.ip().to_string(),
                            port: peer.tcp_port,
                            http_file_port: peer.http_file_port,
                            last_seen,
                        };
                        if let Ok(mut peers) = runtime.peers.lock() {
                            peers.insert(peer.node_id.clone(), peer_info);
                        }
                        // One initiator per pair. The connection carries both directions.
                        if same_workspace && runtime.user_id < peer.user_id {
                            request_sync(&runtime, &peer.user_id, incoming_address);
                        }
                        let _ = app.emit("presence://changed", runtime.snapshot());
                        // Deliver only administrator-issued grants, encrypted
                        // for the discovered recipient, across workspace scopes.
                        if let Some(delivery) = PeerFlight::begin(&runtime.membership_recipients, &peer.user_id) {
                            let db = db.clone();
                            let stopped = runtime.stopped.clone();
                            let address = (addr.ip(), peer.tcp_port).into();
                            thread::spawn(move || deliver_memberships(db, &delivery.user_id, address, stopped));
                        }
                    }
                }
            }
        } else {
            thread::sleep(Duration::from_millis(500));
        }
    }
}

fn deliver_memberships(
    db: Arc<Mutex<Database>>, recipient: &str, address: std::net::SocketAddr, stopped: Arc<AtomicBool>,
) {
    let packets = db.lock().ok().and_then(|db| db.membership_packets_for(recipient).ok()).unwrap_or_default();
    for packet in packets {
        if stopped.load(Ordering::Acquire) { return; }
        let Ok(mut stream) = TcpStream::connect_timeout(&address, Duration::from_secs(3)) else { return; };
        let Ok(body) = serde_json::to_vec(&packet) else { continue; };
        if frame::write(&mut stream, frame::MEMBERSHIP, &body).is_err() { continue; }
        let Ok((frame::MEMBERSHIP, confirmation)) = frame::read_with_timeout(&mut stream, Duration::from_secs(3)) else { continue; };
        let Ok(signature) = std::str::from_utf8(&confirmation) else { continue; };
        if let Ok(database) = db.lock() {
            let _ = database.record_membership_confirmation(&packet, signature);
        }
    }
}

fn handle_connection(mut stream: TcpStream, runtime: NetworkRuntime, db: Arc<Mutex<Database>>) {
    let cancelled = || runtime.stopped.load(Ordering::Acquire);
    let workspace = &runtime.workspace_id;
    if cancelled() { return; }
    let Ok((kind, body)) = frame::read(&mut stream) else { return; };
    if cancelled() { return; }
    if kind == frame::MEMBERSHIP {
        if let Ok(packet) = serde_json::from_slice::<crate::workspace_membership::MembershipPacket>(&body) {
            if crate::receive_workspace_membership(&runtime.app, &packet).is_ok() {
                let confirmation = db.lock().ok().and_then(|database| database.sign_membership_confirmation(&packet).ok());
                if let Some(signature) = confirmation {
                    let _ = frame::write(&mut stream, frame::MEMBERSHIP, signature.as_bytes());
                }
            }
        }
        return;
    }
    if kind == frame::PLUGIN_SESSION {
        plugin_sessions::receive(&runtime, &db, stream, &body);
        return;
    }
    if kind != frame::MESSAGE { return; }
    let connection_key = runtime.workspace_key;
    let Ok(message) = frame::decrypt(kind, &body, &connection_key)
        .and_then(|plain| serde_json::from_slice::<WireMessage>(&plain).map_err(|error| error.to_string()))
    else { return; };
    let (message, connection_key, actor) = match message {
        WireMessage::TransferHello { hello } => {
            let Ok((peer, key)) = sync::accept_transfer(&runtime, &mut stream, hello) else { return; };
            let Ok(request @ (WireMessage::ShareRequest { .. } | WireMessage::FileRequest { .. })) = frame::receive(&mut stream, &key) else { return; };
            (request, key, Some(peer))
        }
        other => (other, connection_key, None),
    };
    match message {
        WireMessage::TransferHello { .. } => (),
        WireMessage::VaultKeyRequest { sender_user_id, workspace_id, request_id, signature } => {
            let Ok(database) = db.lock() else { return; };
            let body = serde_json::to_vec(&("lanmind-vault-key-query-v1", &sender_user_id, &workspace_id, &request_id));
            if workspace_id != *workspace || database.require_workspace_member(&sender_user_id).is_err()
                || body.ok().is_none_or(|body| database.verify_device_message(&sender_user_id, &body, &signature).is_err()) { return; }
            let info = if database.feature_enabled("vault") && database.feature_enabled("chat") {
                runtime.app.try_state::<crate::AppState>().and_then(|state| state.vault.public_info().ok())
            } else { None };
            drop(database);
            let _ = frame::send(&mut stream, &WireMessage::VaultKeyResponse { request_id, info }, &connection_key);
        }
        WireMessage::VaultKeyResponse { .. } => {}
        WireMessage::ShareRequest { sender_workspace_id, request } => {
            if sender_workspace_id == *workspace {
                let Some(actor) = actor else { return; };
                shared_files::serve(stream, request, runtime.shares.clone(), connection_key, runtime.stopped.clone(), actor);
            }
        }
        WireMessage::ShareResponse { .. } => {}
        WireMessage::SyncHello { hello } => {
            let _ = sync::accept(stream, db, &runtime, hello);
        }
        WireMessage::FileRequest {
            sender_user_id,
            sender_workspace_id,
            transfer_id,
            offset,
        } => {
            if sender_workspace_id != *workspace || actor.as_ref() != Some(&sender_user_id) {
                return;
            }
            let Ok(database) = db.lock() else {
                return;
            };
            if cancelled()
                || database
                    .workspace_context()
                    .map_or(true, |c| &c.workspace_id != workspace)
                || !database
                    .can_read_chat_file(&transfer_id, &sender_user_id)
                    .unwrap_or(false)
            {
                return;
            }
            let offer = database.chat_file_offer(&runtime.user_id, &transfer_id).ok().flatten();
            drop(database);
            let Some((path, expected_hash)) = offer else {
                return;
            };
            let path = Path::new(&path);
            let Ok(mut file) = File::open(path) else {
                return;
            };
            let Ok(metadata) = file.metadata() else {
                return;
            };
            if !metadata.is_file() || metadata.len() > MAX_CHAT_FILE_SIZE
                || sha256_open_file(&mut file, |_| {}).ok().as_deref() != Some(expected_hash.as_str()) {
                return;
            }
            let safe_offset = offset.min(metadata.len());
            let header = FileHeader {
                file_name: path
                    .file_name()
                    .and_then(|n| n.to_str())
                    .unwrap_or("file")
                    .into(),
                size_bytes: metadata.len(),
                sha256: expected_hash,
                offset: safe_offset,
            };
            if cancelled() {
                return;
            }
            if frame::send(&mut stream, &header, &connection_key).is_err() { return; }
            if file.seek(SeekFrom::Start(safe_offset)).is_err() { return; }
            let mut buffer = vec![0u8; FILE_CHUNK_SIZE];
            while !cancelled() {
                if !db.lock().is_ok_and(|db| db.can_read_chat_file(&transfer_id, &sender_user_id).unwrap_or(false)) { return; }
                let Ok(read) = file.read(&mut buffer) else {
                    break;
                };
                if read == 0
                    || write_encrypted_file_chunk(&mut stream, &buffer[..read], &connection_key)
                        .is_err()
                {
                    break;
                }
            }
        }
    }
}

impl NetworkRuntime {
    fn sync_address_failed(&self, address: SocketAddr) -> bool {
        self.failed_sync_addresses.lock().ok().is_some_and(|failures| {
            failures.get(&address).is_some_and(|failed| failed.elapsed() < Duration::from_secs(10))
        })
    }

    fn record_sync_connection(&self, address: SocketAddr, success: bool) {
        if let Ok(mut failures) = self.failed_sync_addresses.lock() {
            failures.retain(|_, failed| failed.elapsed() < Duration::from_secs(10));
            if success {
                failures.remove(&address);
            } else {
                failures.insert(address, Instant::now());
            }
        }
    }

    pub fn vault_recipient(&self, recipient: &str) -> Result<crate::vault::sharing::PublicInfo, String> {
        let state = self.app.state::<crate::AppState>();
        let peer = self.online_peers().into_iter().find(|p| p.user_id == recipient);
        let Some(peer) = peer else {
            let db = state.db.lock().map_err(|_| "VAULT_STORAGE")?;
            return db.setting(&format!("vaultVerified:{recipient}"))?.ok_or("VAULT_RECIPIENT_OFFLINE".into())
                .and_then(|raw| serde_json::from_str(&raw).map_err(|_| "VAULT_SHARE".into()));
        };
        let request_id = Uuid::new_v4().to_string();
        let signature = {
            let db = state.db.lock().map_err(|_| "VAULT_STORAGE")?;
            db.sign_device_message(&serde_json::to_vec(&("lanmind-vault-key-query-v1", &self.user_id, &self.workspace_id, &request_id)).map_err(|_| "VAULT_SHARE")?)?
        };
        let address = format!("{}:{}",peer.address,peer.port).parse().map_err(|_| "VAULT_RECIPIENT_OFFLINE")?;
        let mut stream = TcpStream::connect_timeout(&address, Duration::from_secs(3)).map_err(|_| "VAULT_RECIPIENT_OFFLINE")?;
        let _ = stream.set_read_timeout(Some(Duration::from_secs(5))); let _ = stream.set_write_timeout(Some(Duration::from_secs(5)));
        let request = WireMessage::VaultKeyRequest { sender_user_id: self.user_id.clone(), workspace_id: self.workspace_id.clone(), request_id: request_id.clone(), signature };
        frame::send(&mut stream, &request, &self.workspace_key).map_err(|_| "VAULT_RECIPIENT_OFFLINE")?;
        match frame::receive(&mut stream, &self.workspace_key).map_err(|_| "VAULT_RECIPIENT_UNSUPPORTED")? {
            WireMessage::VaultKeyResponse { request_id: response_id, info: Some(info) } if response_id == request_id && info.user_id == recipient => Ok(info),
            _ => Err("VAULT_RECIPIENT_UNSUPPORTED".into())
        }
    }
    pub fn stop(&self) {
        self.stopped
            .store(true, std::sync::atomic::Ordering::Release);
        let _ = self.sync_wake.try_send(());
        let _ = TcpStream::connect_timeout(
            &(Ipv4Addr::LOCALHOST, self.listening_port).into(),
            Duration::from_millis(100),
        );
        if let Ok(mut workers) = self.workers.lock() {
            for worker in workers.drain(..) {
                let _ = worker.join();
            }
        }
        self.shares.clear_uploads();
    }

    pub fn set_http_file_port(&self, port: u16) {
        self.http_file_port
            .store(port, std::sync::atomic::Ordering::Relaxed);
    }

    pub fn get_peer(&self, node_id: &str) -> Option<PeerInfo> {
        self.peers.lock().ok()?.get(node_id).cloned()
    }

    pub fn snapshot(&self) -> NetworkStatus {
        NetworkStatus {
            node_id: self.node_id.clone(),
            workspace_id: self.workspace_id.clone(),
            workspace_revision: self.workspace_revision,
            listening_port: self.listening_port,
            initial_sync: if self.initial_sync_complete.load(Ordering::Acquire) {
                crate::models::InitialSyncStatus::Complete
            } else if self.sync_peers.lock().is_ok_and(|peers| !peers.is_empty()) {
                crate::models::InitialSyncStatus::Syncing
            } else {
                crate::models::InitialSyncStatus::Waiting
            },
            peers: self.online_peers().into_iter()
                .filter(|peer| peer.workspace_id == self.workspace_id)
                .collect(),
        }
    }

    pub(crate) fn online_peers(&self) -> Vec<PeerInfo> {
        let now = chrono::Utc::now();
        self.peers.lock().map(|peers| {
            peers.values()
                .filter(|peer| {
                    chrono::DateTime::parse_from_rfc3339(&peer.last_seen).is_ok_and(|last_seen| {
                        now.signed_duration_since(last_seen.with_timezone(&chrono::Utc)).num_seconds()
                            <= PEER_ONLINE_TIMEOUT_SECS
                    })
                })
                .cloned()
                .collect()
        }).unwrap_or_default()
    }

    pub fn register_file(&self, path: &Path, mut report: impl FnMut(u64, u64)) -> Result<FileOffer, String> {
        let canonical_path = path.canonicalize().map_err(|e| format!("无法读取文件: {e}"))?;
        let metadata = canonical_path.metadata().map_err(|e| format!("无法读取文件: {e}"))?;
        if !metadata.is_file() { return Err("只能发送普通文件".into()); }
        if metadata.len() > MAX_CHAT_FILE_SIZE {
            return Err("单个文件不能超过 2GB".into());
        }
        let transfer_id = Uuid::new_v4().simple().to_string();
        let total = metadata.len();
        report(0, total);
        let mut last_update = Instant::now();
        let sha256 = sha256_file_with_progress(&canonical_path, |loaded| {
            if last_update.elapsed() >= Duration::from_millis(100) {
                report(loaded, total);
                last_update = Instant::now();
            }
        })?;
        if self.stopped.load(Ordering::Acquire) {
            return Err("工作区已切换".into());
        }
        {
            let database = self.db.lock().map_err(|_| "文件传输状态不可用".to_string())?;
            let context = database.workspace_context()?;
            if context.workspace_id != self.workspace_id || context.user_id != self.user_id || context.revision != self.workspace_revision {
                return Err("工作区已切换".into());
            }
            database.remember_chat_file(&self.user_id, &transfer_id,
                canonical_path.to_str().ok_or("不支持的文件路径编码")?, &sha256)?;
        }
        let encoded_node =
            base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(self.node_id.as_bytes());
        Ok(FileOffer {
            transfer_id: transfer_id.clone(),
            source_node_id: self.node_id.clone(),
            file_name: path
                .file_name()
                .and_then(|name| name.to_str())
                .unwrap_or("file")
                .into(),
            size_bytes: metadata.len(),
            sha256,
            url: format!("zhiyu-file://{encoded_node}/{transfer_id}"),
        })
    }

    pub fn download_file(&self, url: &str, destination: &Path) -> Result<String, String> {
        if self.stopped.load(std::sync::atomic::Ordering::Acquire) {
            return Err("工作区已切换".into());
        }
        let raw = url
            .strip_prefix("zhiyu-file://")
            .ok_or_else(|| "无效的局域网文件地址".to_string())?;
        let (node_part, transfer_id) = raw
            .split_once('/')
            .ok_or_else(|| "文件地址缺少传输编号".to_string())?;
        let node_id = String::from_utf8(
            base64::engine::general_purpose::URL_SAFE_NO_PAD
                .decode(node_part)
                .map_err(|_| "无效的文件源节点".to_string())?,
        )
        .map_err(|_| "无效的文件源节点".to_string())?;
        let peer = self
            .peers
            .lock()
            .map_err(|_| "节点列表不可用".to_string())?
            .get(&node_id)
            .cloned()
            .ok_or_else(|| "文件源节点当前不在线".to_string())?;
        let mut stream = TcpStream::connect((peer.address.as_str(), peer.port))
            .map_err(|e| format!("无法连接文件源: {e}"))?;
        let _ = stream.set_read_timeout(Some(Duration::from_secs(10)));
        let _ = stream.set_write_timeout(Some(Duration::from_secs(10)));
        let expected = self.db.lock().map_err(|e|e.to_string())?.chat_file_identity(url, &self.user_id)?;
        use sha2::{Digest, Sha256};
        let identity = format!("{:x}",Sha256::digest(serde_json::to_vec(&(&self.workspace_id,url,&expected,destination)).map_err(|e|e.to_string())?));
        let part_path = destination.with_file_name(format!(".lanmind-{identity}.part"));
        crate::desktop_policy::check_path(&part_path)?;
        let offset = std::fs::metadata(&part_path)
            .map(|meta| meta.len())
            .unwrap_or(0);
        let connection_key = sync::open_transfer(self, &mut stream, &peer.user_id)?;
        let request = WireMessage::FileRequest {
            sender_user_id: self.user_id.clone(),
            sender_workspace_id: self.workspace_id.clone(),
            transfer_id: transfer_id.into(),
            offset,
        };
        frame::send(&mut stream, &request, &connection_key)?;
        let header: FileHeader = frame::receive(&mut stream, &connection_key)?;
        let mut reader = BufReader::new(stream);
        if header.size_bytes != expected.0 || !header.sha256.eq_ignore_ascii_case(&expected.1) {
            return Err("文件与聊天消息登记信息不一致".into());
        }
        if header.size_bytes > MAX_CHAT_FILE_SIZE || offset > header.size_bytes {
            return Err("本地断点超过源文件大小".into());
        }
        if header.offset != offset {
            return Err("文件源返回的断点位置不一致".into());
        }
        let mut output = OpenOptions::new()
            .create(true)
            .append(true)
            .open(&part_path)
            .map_err(|e| e.to_string())?;
        let mut received = offset;
        while let Some(chunk) = read_encrypted_file_chunk(&mut reader, &connection_key)? {
            if self.stopped.load(std::sync::atomic::Ordering::Acquire) {
                return Err("工作区已切换，传输已停止".into());
            }
            if received + chunk.len() as u64 > header.size_bytes {
                return Err("文件源返回的数据超过声明大小".into());
            }
            output.write_all(&chunk).map_err(|e| e.to_string())?;
            received += chunk.len() as u64;
            let _ = self.app.emit("transfer://progress", serde_json::json!({"workspaceId":self.workspace_id,"transferId":transfer_id,"received":received,"total":header.size_bytes}));
        }
        drop(output);
        if received != header.size_bytes {
            return Err(format!(
                "文件传输未完成（{received}/{}）",
                header.size_bytes
            ));
        }
        if sha256_file(&part_path)? != expected.1 {
            std::fs::remove_file(&part_path).map_err(|e|e.to_string())?;
            return Err("文件校验失败，请重新下载".into());
        }
        if self.stopped.load(Ordering::Acquire) || crate::app_interface_locked(&self.app) { return Err("Download cancelled".into()); }
        let db=self.db.lock().map_err(|e|e.to_string())?;
        db.require_workspace_member(&peer.user_id)?;
        if self.stopped.load(Ordering::Acquire) || db.chat_file_identity(url, &self.user_id)? != expected {return Err("Download cancelled".into());}
        std::fs::rename(&part_path, destination).map_err(|e| e.to_string())?;
        Ok(destination.to_string_lossy().into())
    }
}

pub(crate) fn sha256_file(path: &Path) -> Result<String, String> {
    sha256_file_with_progress(path, |_| {})
}

fn sha256_file_with_progress(path: &Path, report: impl FnMut(u64)) -> Result<String, String> {
    let mut file = File::open(path).map_err(|e| e.to_string())?;
    sha256_open_file(&mut file, report)
}

fn sha256_open_file(file: &mut File, mut report: impl FnMut(u64)) -> Result<String, String> {
    use sha2::{Digest, Sha256};
    let mut digest = Sha256::new();
    let mut buffer = vec![0u8; 1024 * 1024];
    let mut loaded = 0;
    loop {
        let read = file.read(&mut buffer).map_err(|e| e.to_string())?;
        if read == 0 {
            break;
        }
        digest.update(&buffer[..read]);
        loaded += read as u64;
        report(loaded);
    }
    Ok(format!("{:x}", digest.finalize()))
}

fn write_encrypted_file_chunk<W: Write>(
    writer: &mut W,
    plaintext: &[u8],
    key: &[u8; 32],
) -> Result<(), String> {
    if plaintext.is_empty() || plaintext.len() > FILE_CHUNK_SIZE {
        return Err("文件分块大小无效".into());
    }
    let mut nonce_bytes = [0u8; 12];
    rand::thread_rng().fill_bytes(&mut nonce_bytes);
    let encrypted = ChaCha20Poly1305::new(Key::from_slice(key))
        .encrypt(Nonce::from_slice(&nonce_bytes), plaintext)
        .map_err(|e| format!("文件分块加密失败: {e}"))?;
    let frame_size = nonce_bytes.len() + encrypted.len();
    let frame_size = u32::try_from(frame_size).map_err(|_| "文件分块过大".to_string())?;
    writer
        .write_all(&frame_size.to_be_bytes())
        .and_then(|_| writer.write_all(&nonce_bytes))
        .and_then(|_| writer.write_all(&encrypted))
        .map_err(|e| e.to_string())
}

fn read_encrypted_file_chunk<R: Read>(
    reader: &mut R,
    key: &[u8; 32],
) -> Result<Option<Vec<u8>>, String> {
    let mut size_bytes = [0u8; 4];
    let first = reader
        .read(&mut size_bytes[..1])
        .map_err(|e| e.to_string())?;
    if first == 0 {
        return Ok(None);
    }
    reader
        .read_exact(&mut size_bytes[1..])
        .map_err(|e| match e.kind() {
            ErrorKind::UnexpectedEof => "文件分块长度不完整".to_string(),
            _ => e.to_string(),
        })?;
    let frame_size = u32::from_be_bytes(size_bytes) as usize;
    if !(FILE_FRAME_OVERHEAD..=FILE_CHUNK_SIZE + FILE_FRAME_OVERHEAD).contains(&frame_size) {
        return Err("文件分块长度无效".into());
    }
    let mut frame = vec![0u8; frame_size];
    reader.read_exact(&mut frame).map_err(|e| e.to_string())?;
    let (nonce, encrypted) = frame.split_at(12);
    let plaintext = ChaCha20Poly1305::new(Key::from_slice(key))
        .decrypt(Nonce::from_slice(nonce), encrypted)
        .map_err(|_| "文件分块校验失败".to_string())?;
    if plaintext.is_empty() || plaintext.len() > FILE_CHUNK_SIZE {
        return Err("解密后的文件分块大小无效".into());
    }
    Ok(Some(plaintext))
}

fn derive_workspace_key(token: &str) -> [u8; 32] {
    use sha2::{Digest, Sha256};
    let mut digest = Sha256::new();
    digest.update(b"lanmind-workspace-v6\0");
    digest.update(token.as_bytes());
    digest.finalize().into()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Cursor;

    #[test]
    fn encrypted_file_chunks_round_trip_and_reject_wrong_key() {
        let key = derive_workspace_key("workspace-secret");
        let wrong_key = derive_workspace_key("wrong-secret");
        let first = vec![0x5a; FILE_CHUNK_SIZE];
        let second = b"last chunk".to_vec();
        let mut wire = Vec::new();
        write_encrypted_file_chunk(&mut wire, &first, &key).expect("first chunk should encrypt");
        write_encrypted_file_chunk(&mut wire, &second, &key).expect("second chunk should encrypt");

        let mut reader = Cursor::new(&wire);
        assert_eq!(
            read_encrypted_file_chunk(&mut reader, &key)
                .expect("first chunk should decrypt")
                .expect("first chunk should exist"),
            first
        );
        assert_eq!(
            read_encrypted_file_chunk(&mut reader, &key)
                .expect("second chunk should decrypt")
                .expect("second chunk should exist"),
            second
        );
        assert!(read_encrypted_file_chunk(&mut reader, &key)
            .expect("stream end should be valid")
            .is_none());
        assert!(read_encrypted_file_chunk(&mut Cursor::new(&wire), &wrong_key).is_err());
    }

    #[test]
    fn sha256_is_computed_streamingly() {
        let path = std::env::temp_dir().join(format!("zhiyu-hash-{}.tmp", Uuid::new_v4()));
        std::fs::write(&path, b"abc").expect("test file should be created");
        let hash = sha256_file(&path).expect("hash should be computed");
        let _ = std::fs::remove_file(&path);
        assert_eq!(
            hash,
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
        );
    }
}
