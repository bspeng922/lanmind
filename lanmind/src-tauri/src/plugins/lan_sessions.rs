//! Two-party plugin sessions on the existing signed LAN transport.
use super::{frame, NetworkRuntime, PeerInfo};
use crate::{
    db::Database,
    plugins::{
        invite_messages, notifications,
        package::{digest, fail, Result},
        Installed,
    },
    workspace_scope::WorkspaceContext,
    AppState,
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    collections::{HashMap, VecDeque},
    net::{SocketAddr, TcpStream},
    sync::{atomic::Ordering, Arc, Mutex},
    time::Duration,
};
use tauri::{AppHandle, Manager};
use uuid::Uuid;

const INVITE_SECONDS: i64 = 120;
const MAX_ADVERTISEMENTS: usize = 128;
const MAX_LOG_BYTES: usize = 128 * 1024;
const MAX_ENTRY_BYTES: usize = 512;
const MAX_ROOMS: usize = 64;

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Channel {
    plugin_key: String,
    protocol: u16,
}

impl Channel {
    fn for_plugin(plugin: &Installed) -> Result<Self> {
        let protocol = plugin
            .manifest
            .lan_session
            .as_ref()
            .filter(|_| plugin.enabled && plugin.available && plugin.manifest.compatible())
            .ok_or_else(|| fail("LAN_UNAVAILABLE"))?
            .protocol;
        Ok(Self {
            plugin_key: plugin.plugin_key.clone(),
            protocol,
        })
    }

    fn advertisement(&self) -> String {
        digest(
            format!(
                "lanmind-plugin-lan-v1\0{}\0{}",
                self.plugin_key, self.protocol
            )
            .as_bytes(),
        )[..32]
            .to_owned()
    }
}

pub(super) fn advertisements(db: &Database) -> Vec<String> {
    db.enabled_lan_plugins(MAX_ADVERTISEMENTS)
        .unwrap_or_default()
        .into_iter()
        .map(|(plugin_key, protocol)| {
            Channel {
                plugin_key,
                protocol,
            }
            .advertisement()
        })
        .collect()
}

pub(super) fn discovery_body(signature: &str, channels: &[String]) -> Result<Vec<u8>> {
    serde_json::to_vec(&("lanmind-plugin-lan-presence-v1", signature, channels))
        .map_err(|_| fail("LAN_INVALID"))
}

pub(super) fn verified_advertisements(
    public_key: &str,
    base_signature: &str,
    signature: &str,
    channels: Vec<String>,
) -> Vec<String> {
    if signature.is_empty()
        || channels.len() > MAX_ADVERTISEMENTS
        || !channels.iter().all(|channel| {
            channel.len() == 32 && channel.bytes().all(|byte| byte.is_ascii_hexdigit())
        })
    {
        return Vec::new();
    }
    if discovery_body(base_signature, &channels)
        .and_then(|body| crate::workspace_membership::verify(public_key, &body, signature))
        .is_ok()
    {
        channels
    } else {
        Vec::new()
    }
}

fn now() -> i64 {
    chrono::Utc::now().timestamp()
}

#[derive(Clone, Copy, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
enum Phase {
    Waiting,
    Playing,
    Declined,
    Cancelled,
    Expired,
    Finished,
    Interrupted,
}

impl Phase {
    fn ongoing(self) -> bool {
        matches!(self, Self::Waiting | Self::Playing)
    }
}

#[derive(Clone, Copy, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
enum Participant {
    Host,
    Guest,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Position {
    id: Uuid,
    revision: u32,
    phase: Phase,
    entries: Vec<Value>,
    ended_by: Option<Participant>,
}

struct Room {
    channel: Channel,
    position: Position,
    peer: PeerInfo,
    host: bool,
    expires_at: i64,
    opened: std::time::Instant,
    bytes: usize,
}

impl Room {
    fn new(channel: Channel, id: Uuid, peer: PeerInfo, host: bool, expires_at: i64) -> Self {
        Self {
            channel,
            peer,
            host,
            expires_at,
            opened: std::time::Instant::now(),
            bytes: 0,
            position: Position {
                id,
                revision: 0,
                phase: Phase::Waiting,
                entries: Vec::new(),
                ended_by: None,
            },
        }
    }

    fn set_phase(&mut self, phase: Phase) {
        self.position.phase = phase;
        self.position.revision += 1;
    }

    fn expire(&mut self) {
        if self.position.phase == Phase::Waiting && now() >= self.expires_at {
            self.set_phase(Phase::Expired);
        }
    }

    fn respond(&mut self, accept: bool) -> Result<bool> {
        self.expire();
        let next = if accept {
            Phase::Playing
        } else {
            Phase::Declined
        };
        if self.position.phase == next || (accept && self.position.phase == Phase::Finished) {
            return Ok(false);
        }
        if self.position.phase != Phase::Waiting {
            return Err(fail("LAN_STALE"));
        }
        self.set_phase(next);
        Ok(true)
    }

    fn append(
        &mut self,
        actor: Participant,
        index: usize,
        data: Value,
        complete: bool,
    ) -> Result<()> {
        if (index % 2 == 0) != (actor == Participant::Host) {
            return Err(fail("LAN_STALE"));
        }
        if let Some(previous) = self.position.entries.get(index) {
            return if previous == &data {
                Ok(())
            } else {
                Err(fail("LAN_STALE"))
            };
        }
        if self.position.phase != Phase::Playing || index != self.position.entries.len() {
            return Err(fail("LAN_STALE"));
        }
        let bytes = data.to_string().len() + 1;
        if bytes > MAX_ENTRY_BYTES || self.bytes + bytes > MAX_LOG_BYTES {
            return Err(fail("LAN_LIMIT"));
        }
        self.bytes += bytes;
        self.position.entries.push(data);
        self.set_phase(if complete {
            Phase::Finished
        } else {
            Phase::Playing
        });
        Ok(())
    }

    fn end(&mut self, actor: Participant) -> Result<()> {
        if self.position.phase != Phase::Finished {
            if self.position.phase != Phase::Playing {
                return Err(fail("LAN_STALE"));
            }
            self.position.ended_by = Some(actor);
            self.set_phase(Phase::Finished);
        }
        Ok(())
    }

    fn view(&self, connected: bool) -> Value {
        json!({
            "position": self.position, "incoming": !self.host, "opponent": peer_name(&self.peer),
            "connected": connected, "expiresAt": self.expires_at * 1000,
        })
    }

    fn matches_peer(&self, peer: &PeerInfo) -> bool {
        self.peer.device_id == peer.device_id && self.peer.user_id == peer.user_id
    }
}

#[derive(Default)]
pub(super) struct Rooms {
    rooms: VecDeque<Room>,
    current: HashMap<String, Uuid>,
}

impl Rooms {
    fn room(&mut self, channel: &Channel, id: Uuid) -> Result<&mut Room> {
        let room = self
            .rooms
            .iter_mut()
            .find(|room| room.position.id == id && &room.channel == channel)
            .ok_or_else(|| fail("LAN_STALE"))?;
        room.expire();
        Ok(room)
    }

    fn add(&mut self, room: Room) -> Result<()> {
        if self.rooms.iter().any(|previous| previous.channel == room.channel
            && previous.matches_peer(&room.peer) && previous.host == room.host
            && previous.opened.elapsed().as_secs() < 3) {
            return Err(fail("LAN_BUSY"));
        }
        if let Some(id) = self.current.get(&room.channel.plugin_key).copied() {
            if self
                .rooms
                .iter_mut()
                .find(|old| old.position.id == id)
                .is_some_and(|old| {
                    old.expire();
                    old.channel == room.channel && old.position.phase.ongoing()
                })
            {
                return Err(fail("LAN_BUSY"));
            }
        }
        if self.rooms.len() >= MAX_ROOMS {
            let index = self
                .rooms
                .iter_mut()
                .position(|item| {
                    item.expire();
                    !item.position.phase.ongoing() && now() > item.expires_at
                })
                .ok_or_else(|| fail("LAN_BUSY"))?;
            if let Some(removed) = self.rooms.remove(index) {
                self.current.retain(|_, id| *id != removed.position.id);
            }
        }
        self.current
            .insert(room.channel.plugin_key.clone(), room.position.id);
        self.rooms.push_back(room);
        Ok(())
    }
}

#[derive(Deserialize, Serialize)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
enum Action {
    Invite {
        id: Uuid,
        expires_at: i64,
    },
    Respond {
        id: Uuid,
        accept: bool,
    },
    Cancel {
        id: Uuid,
    },
    State {
        id: Uuid,
        revision: u32,
    },
    Append {
        id: Uuid,
        index: usize,
        data: Value,
        complete: bool,
    },
    End {
        id: Uuid,
    },
    Exit {
        id: Uuid,
    },
}

impl Action {
    fn id(&self) -> Uuid {
        match *self {
            Self::Invite { id, .. }
            | Self::Respond { id, .. }
            | Self::Cancel { id }
            | Self::State { id, .. }
            | Self::Append { id, .. }
            | Self::End { id }
            | Self::Exit { id } => id,
        }
    }
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Signed<T> {
    body: T,
    signature: String,
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Request {
    from: String,
    to: String,
    nonce: Uuid,
    channel: Channel,
    action: Action,
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Reply {
    nonce: Uuid,
    result: Result<Option<Position>>,
}

fn signed_bytes<T: Serialize>(label: &str, body: &T) -> Result<Vec<u8>> {
    serde_json::to_vec(&("lanmind-plugin-lan-v1", label, body)).map_err(|_| fail("LAN_INVALID"))
}

fn network(app: &AppHandle, scope: &WorkspaceContext) -> Result<NetworkRuntime> {
    if crate::app_interface_locked(app) {
        return Err("APP_LOCKED".into());
    }
    let state = app.state::<AppState>();
    let runtime = state.network.lock().map_err(|_| fail("STATE"))?.clone();
    matches_scope(&runtime, scope)
        .then_some(runtime)
        .ok_or_else(|| fail("LAN_UNAVAILABLE"))
}

fn matches_scope(runtime: &NetworkRuntime, scope: &WorkspaceContext) -> bool {
    !runtime.stopped.load(Ordering::Acquire)
        && runtime.workspace_revision == scope.revision
        && runtime.workspace_id == scope.workspace_id
        && runtime.user_id == scope.user_id
}

fn peer(runtime: &NetworkRuntime, node: &str) -> Option<PeerInfo> {
    let peers = runtime.peers.lock().ok()?;
    let peer = peers.get(node)?;
    let last_seen = chrono::DateTime::parse_from_rfc3339(&peer.last_seen).ok()?;
    (now() - last_seen.timestamp() <= super::PEER_ONLINE_TIMEOUT_SECS).then(|| peer.clone())
}

fn peer_name(peer: &PeerInfo) -> String {
    peer.display_name
        .chars()
        .filter(|c| !c.is_control())
        .take(80)
        .collect()
}

fn plugin_key(db: &Database, user: &str) -> Result<[u8;32]> {
    // Cross-workspace sessions keep their explicit invitation flow and use the
    // two pinned device keys independently of the workspace transport key.
    db.peer_transport_key(user, &[0;32], b"lanmind-plugin-session-v6").map_err(|_| fail("LAN_INVALID"))
}

fn send(
    runtime: &NetworkRuntime,
    destination: &PeerInfo,
    channel: &Channel,
    action: Action,
) -> Result<Option<Position>> {
    let offline = || fail("LAN_OFFLINE");
    let invalid = || fail("LAN_INVALID");
    let body = Request {
        from: runtime.node_id.clone(),
        to: destination.device_id.clone(),
        nonce: Uuid::new_v4(),
        channel: channel.clone(),
        action,
    };
    let id = body.action.id();
    let nonce = body.nonce;
    let state = runtime.app.state::<AppState>();
    let (signature,key) = {
        let db = state.db.lock().map_err(|_| fail("STORAGE"))?;
        (db.sign_device_message(&signed_bytes("request", &body)?)?, plugin_key(&db,&destination.user_id)?)
    };
    let bytes = serde_json::to_vec(&Signed { body, signature }).map_err(|_| invalid())?;
    let ip = destination.address.parse().map_err(|_| offline())?;
    let address = SocketAddr::new(ip, destination.port);
    let mut stream =
        TcpStream::connect_timeout(&address, Duration::from_secs(2)).map_err(|_| offline())?;
    frame::write(&mut stream, frame::PLUGIN_SESSION, runtime.node_id.as_bytes()).map_err(|_| offline())?;
    frame::send_bytes(&mut stream, frame::PLUGIN_SESSION, &bytes, &key).map_err(|_| offline())?;
    let (kind, bytes) =
        frame::read_with_timeout(&mut stream, Duration::from_secs(4)).map_err(|_| offline())?;
    if kind != frame::PLUGIN_SESSION {
        return Err(invalid());
    }
    let bytes = frame::decrypt(kind, &bytes, &key).map_err(|_|invalid())?;
    let reply: Signed<Reply> = serde_json::from_slice(&bytes).map_err(|_| invalid())?;
    state
        .db
        .lock()
        .map_err(|_| fail("STORAGE"))?
        .verify_device_message(
            &destination.user_id,
            &signed_bytes("reply", &reply.body)?,
            &reply.signature,
        )
        .map_err(|_| invalid())?;
    if reply.body.nonce != nonce {
        return Err(invalid());
    }
    let position = reply.body.result?;
    if position.as_ref().is_some_and(|position| position.id != id) {
        return Err(invalid());
    }
    Ok(position)
}

pub(super) fn receive(
    runtime: &NetworkRuntime,
    db: &Arc<Mutex<Database>>,
    mut stream: TcpStream,
    bytes: &[u8],
) {
    if bytes.len() > 1024 {return;}
    let Ok(node) = std::str::from_utf8(bytes) else {return;};
    let Some(peer) = peer(runtime,node) else {return;};
    let Some(key) = db.lock().ok().and_then(|db|plugin_key(&db,&peer.user_id).ok()) else {return;};
    let Ok(bytes) = frame::receive_bytes(&mut stream,frame::PLUGIN_SESSION,&key) else {return;};
    let Ok(request) = serde_json::from_slice::<Signed<Request>>(&bytes) else {
        return;
    };
    let Signed { body, signature } = request;
    let Ok(data) = signed_bytes("request", &body) else {
        return;
    };
    let Request {
        from,
        to,
        nonce,
        channel,
        action,
    } = body;
    if to != runtime.node_id || from != node {
        return;
    }
    if stream
        .peer_addr()
        .ok()
        .is_none_or(|address| address.ip().to_string() != peer.address)
    {
        return;
    }
    let Ok(database) = db.lock() else {
        return;
    };
    if database
        .verify_device_message(&peer.user_id, &data, &signature)
        .is_err()
    {
        return;
    }
    let scope = database.workspace_context();
    let plugin = database
        .installed_plugin(&channel.plugin_key)
        .ok()
        .filter(|installed| Channel::for_plugin(installed).ok().as_ref() == Some(&channel));
    drop(database);
    let result = match (plugin, scope) {
        (Some(plugin), Ok(scope))
            if matches_scope(runtime, &scope) && !crate::app_interface_locked(&runtime.app) =>
        {
            apply_remote(runtime, &scope, &plugin, &channel, peer, action)
        }
        _ => Err(fail("LAN_UNAVAILABLE")),
    };
    let body = Reply { nonce, result };
    let Ok(data) = signed_bytes("reply", &body) else {
        return;
    };
    let Ok(database) = db.lock() else {
        return;
    };
    let Ok(signature) = database.sign_device_message(&data) else {
        return;
    };
    drop(database);
    if let Ok(bytes) = serde_json::to_vec(&Signed { body, signature }) {
        let _ = frame::send_bytes(&mut stream, frame::PLUGIN_SESSION, &bytes, &key);
    }
}

fn invite(
    runtime: &NetworkRuntime,
    scope: &WorkspaceContext,
    plugin: &Installed,
    channel: &Channel,
    target: PeerInfo,
) -> Result<Value> {
    let id = Uuid::new_v4();
    let expires_at = now() + INVITE_SECONDS;
    runtime
        .plugin_sessions
        .lock()
        .map_err(|_| fail("STATE"))?
        .add(Room::new(
            channel.clone(),
            id,
            target.clone(),
            true,
            expires_at,
        ))?;
    let result = send(runtime, &target, channel, Action::Invite { id, expires_at });
    let mut rooms = runtime.plugin_sessions.lock().map_err(|_| fail("STATE"))?;
    let room = rooms.room(channel, id)?;
    if let Err(error) = result {
        if room.position.phase == Phase::Waiting {
            room.set_phase(Phase::Cancelled);
            drop(rooms);
            if error == fail("LAN_OFFLINE") {
                let _ = send(runtime, &target, channel, Action::Cancel { id });
            }
            return Err(error);
        }
    }
    let view = room.view(true);
    drop(rooms);
    invite_messages::send(&runtime.app, scope, plugin, &target, id);
    Ok(view)
}

fn apply_remote(
    runtime: &NetworkRuntime,
    scope: &WorkspaceContext,
    plugin: &Installed,
    channel: &Channel,
    peer: PeerInfo,
    action: Action,
) -> Result<Option<Position>> {
    let mut rooms = runtime.plugin_sessions.lock().map_err(|_| fail("STATE"))?;
    let id = action.id();
    if let Action::Invite { expires_at, .. } = action {
        if let Ok(room) = rooms.room(channel, id) {
            if room.host || !room.matches_peer(&peer) {
                return Err(fail("LAN_STALE"));
            }
            return Ok(Some(room.position.clone()));
        }
        if !peer.plugin_sessions.contains(&channel.advertisement()) {
            return Err(fail("LAN_UNAVAILABLE"));
        }
        let time = now();
        if !(time + 1..=time + INVITE_SECONDS + 30).contains(&expires_at) {
            return Err(fail("LAN_STALE"));
        }
        let sender = peer_name(&peer);
        let sender_id = peer.user_id.clone();
        let expiry = expires_at.min(time + INVITE_SECONDS);
        let room = Room::new(channel.clone(), id, peer, false, expiry);
        let position = room.position.clone();
        rooms.add(room)?;
        drop(rooms);
        if let Err(error) = notifications::show_invite(
            &runtime.app,
            plugin,
            scope,
            id,
            sender_id,
            sender,
            expiry * 1000,
        ) {
            if let Ok(mut rooms) = runtime.plugin_sessions.lock() {
                if let Ok(room) = rooms.room(channel, id) {
                    room.set_phase(Phase::Cancelled);
                }
            }
            return Err(error);
        }
        if runtime.plugin_sessions.lock().is_ok_and(|mut rooms| {
            rooms
                .room(channel, id)
                .is_ok_and(|room| room.position.phase != Phase::Waiting)
        }) {
            notifications::close_invite(&runtime.app, id);
        }
        return Ok(Some(position));
    }
    let room = rooms.room(channel, id)?;
    if !room.matches_peer(&peer) {
        return Err(fail("LAN_STALE"));
    }
    if !room.host {
        if matches!(action, Action::Cancel { .. })
            && matches!(room.position.phase, Phase::Waiting | Phase::Cancelled)
        {
            if room.position.phase == Phase::Waiting {
                room.set_phase(Phase::Cancelled);
            }
            let position = room.position.clone();
            drop(rooms);
            notifications::close_invite(&runtime.app, id);
            return Ok(Some(position));
        }
        return Err(fail("LAN_STALE"));
    }
    let mut accepted = false;
    match action {
        Action::Respond { accept, .. } => {
            accepted = room.respond(accept)? && accept;
        }
        Action::Append {
            index,
            data,
            complete,
            ..
        } => room.append(Participant::Guest, index, data, complete)?,
        Action::End { .. } => room.end(Participant::Guest)?,
        Action::Exit { .. } if room.position.phase == Phase::Playing => {
            room.set_phase(Phase::Interrupted)
        }
        Action::Exit { .. } => (),
        Action::State { revision, .. } if revision == room.position.revision => return Ok(None),
        Action::State { .. } => (),
        _ => return Err(fail("LAN_INVALID")),
    }
    let position = room.position.clone();
    drop(rooms);
    if accepted {
        runtime
            .app
            .state::<AppState>()
            .file_server
            .plugins
            .activate(
                &runtime.app,
                &channel.plugin_key,
                scope,
                true,
                "lanmind:lan-session",
            );
    }
    Ok(Some(position))
}

fn update_from_host(
    runtime: &NetworkRuntime,
    channel: &Channel,
    id: Uuid,
    result: Result<Option<Position>>,
) -> Result<Value> {
    let mut rooms = runtime.plugin_sessions.lock().map_err(|_| fail("STATE"))?;
    let room = rooms.room(channel, id)?;
    if let Some(position) = result? {
        if position.revision > room.position.revision && room.position.phase.ongoing() {
            if position.id != id || !position.entries.starts_with(&room.position.entries) || position.revision == u32::MAX {
                return Err(fail("LAN_STALE"));
            }
            let mut bytes = 0;
            for entry in &position.entries {
                let len = entry.to_string().len()+1;
                bytes += len;
                if len > MAX_ENTRY_BYTES || bytes > MAX_LOG_BYTES {return Err(fail("LAN_LIMIT"));}
            }
            room.bytes = bytes;
            room.position = position;
        }
    }
    Ok(room.view(true))
}

pub(crate) fn respond(
    app: &AppHandle,
    scope: &WorkspaceContext,
    plugin_key: &str,
    id: Uuid,
    accept: bool,
) -> Result<()> {
    let runtime = network(app, scope)?;
    let (channel, node, user) = {
        let mut rooms = runtime.plugin_sessions.lock().map_err(|_| fail("STATE"))?;
        let room = rooms
            .rooms
            .iter_mut()
            .find(|room| room.position.id == id && room.channel.plugin_key == plugin_key)
            .ok_or_else(|| fail("NOTIFICATION_STALE"))?;
        room.expire();
        if room.host || room.position.phase != Phase::Waiting {
            return Err(fail("NOTIFICATION_STALE"));
        }
        if !accept {
            room.respond(false)?;
        }
        (
            room.channel.clone(),
            room.peer.device_id.clone(),
            room.peer.user_id.clone(),
        )
    };
    let target = peer(&runtime, &node).filter(|peer| peer.user_id == user);
    if !accept {
        if let Some(target) = target {
            let _ = send(&runtime, &target, &channel, Action::Respond { id, accept });
        }
        return Ok(());
    }
    let target = target.ok_or_else(|| fail("LAN_OFFLINE"))?;
    match send(&runtime, &target, &channel, Action::Respond { id, accept }) {
        Ok(Some(position))
            if position.phase == Phase::Playing || position.phase == Phase::Finished =>
        {
            let mut rooms = runtime.plugin_sessions.lock().map_err(|_| fail("STATE"))?;
            let room = rooms.room(&channel, id)?;
            if matches!(room.position.phase, Phase::Waiting | Phase::Expired) {
                room.position = position;
            }
            Ok(())
        }
        Err(error) if error == fail("LAN_OFFLINE") => Err(error),
        _ => Err(fail("NOTIFICATION_STALE")),
    }
}

pub(crate) fn invoke(
    app: &AppHandle,
    scope: &WorkspaceContext,
    plugin: &Installed,
    method: &str,
    payload: Value,
) -> Result<Value> {
    let runtime = network(app, scope)?;
    let channel = Channel::for_plugin(plugin)?;
    let advertisement = channel.advertisement();
    if method == "lanSessions.peers" {
        let peers: Vec<_> = runtime
            .snapshot()
            .peers
            .into_iter()
            .filter(|peer| peer.plugin_sessions.contains(&advertisement))
            .map(|peer| json!({"id": peer.device_id, "name": peer_name(&peer)}))
            .collect();
        return Ok(json!(peers));
    }
    if method == "lanSessions.invite" {
        let node = payload["peerId"]
            .as_str()
            .ok_or_else(|| fail("ARGUMENTS"))?;
        let target = peer(&runtime, node)
            .filter(|peer| peer.plugin_sessions.contains(&advertisement))
            .ok_or_else(|| fail("LAN_OFFLINE"))?;
        return invite(&runtime, scope, plugin, &channel, target);
    }

    let mut rooms = runtime.plugin_sessions.lock().map_err(|_| fail("STATE"))?;
    let id = if method == "lanSessions.state" {
        let Some(id) = rooms.current.get(&channel.plugin_key).copied() else {
            return Ok(Value::Null);
        };
        if rooms.room(&channel, id).is_err() {
            return Ok(Value::Null);
        }
        id
    } else {
        serde_json::from_value(payload["id"].clone()).map_err(|_| fail("ARGUMENTS"))?
    };
    let room = rooms.room(&channel, id)?;
    let target = peer(&runtime, &room.peer.device_id).filter(|peer| room.matches_peer(peer));
    match method {
        "lanSessions.state" => {
            if room.host || room.position.phase != Phase::Playing {
                return Ok(room.view(target.is_some()));
            }
            let revision = room.position.revision;
            drop(rooms);
            let reply = target
                .as_ref()
                .ok_or_else(|| fail("LAN_OFFLINE"))
                .and_then(|target| {
                    send(&runtime, target, &channel, Action::State { id, revision })
                });
            match update_from_host(&runtime, &channel, id, reply) {
                Ok(view) => Ok(view),
                Err(error) => {
                    let mut rooms = runtime.plugin_sessions.lock().map_err(|_| fail("STATE"))?;
                    let room = rooms.room(&channel, id)?;
                    if error == fail("LAN_STALE")
                        && room.position.phase == Phase::Playing
                        && room.position.revision == revision
                    {
                        room.set_phase(Phase::Interrupted);
                    }
                    Ok(room.view(false))
                }
            }
        }
        "lanSessions.cancel" => {
            if !room.host || room.position.phase != Phase::Waiting {
                return Err(fail("LAN_STALE"));
            }
            room.set_phase(Phase::Cancelled);
            let view = room.view(target.is_some());
            drop(rooms);
            if let Some(target) = target {
                let _ = send(&runtime, &target, &channel, Action::Cancel { id });
            }
            Ok(view)
        }
        "lanSessions.leave" => {
            if room.position.phase == Phase::Waiting {
                return Err(fail("LAN_BUSY"));
            }
            let tell_host = !room.host && room.position.phase == Phase::Playing;
            if room.position.phase == Phase::Playing {
                room.set_phase(Phase::Interrupted);
            }
            if rooms.current.get(&channel.plugin_key) == Some(&id) {
                rooms.current.remove(&channel.plugin_key);
            }
            drop(rooms);
            if tell_host {
                if let Some(target) = target {
                    let _ = send(&runtime, &target, &channel, Action::Exit { id });
                }
            }
            Ok(Value::Null)
        }
        "lanSessions.append" | "lanSessions.end" => {
            let action = if method == "lanSessions.append" {
                let index = serde_json::from_value(payload["index"].clone())
                    .map_err(|_| fail("ARGUMENTS"))?;
                let complete = payload["complete"]
                    .as_bool()
                    .ok_or_else(|| fail("ARGUMENTS"))?;
                let data = payload["data"].clone();
                if data.to_string().len() >= MAX_ENTRY_BYTES {
                    return Err(fail("LAN_LIMIT"));
                }
                Action::Append {
                    id,
                    index,
                    data,
                    complete,
                }
            } else {
                Action::End { id }
            };
            if room.host {
                match action {
                    Action::Append {
                        index,
                        data,
                        complete,
                        ..
                    } => room.append(Participant::Host, index, data, complete)?,
                    Action::End { .. } => room.end(Participant::Host)?,
                    _ => unreachable!(),
                }
                return Ok(room.view(target.is_some()));
            }
            drop(rooms);
            let reply = target
                .as_ref()
                .ok_or_else(|| fail("LAN_OFFLINE"))
                .and_then(|target| send(&runtime, target, &channel, action));
            update_from_host(&runtime, &channel, id, reply)
        }
        _ => Err(fail("METHOD")),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{net::TcpListener, path::Path};

    fn room(protocol: u16) -> Room {
        Room::new(
            Channel {
                plugin_key: "unsigned/example".into(),
                protocol,
            },
            Uuid::new_v4(),
            PeerInfo {
                device_id: "other".into(),
                user_id: "other".into(),
                address: "127.0.0.1".into(),
                workspace_id: "test".into(),
                display_name: "Other".into(),
                port: 1,
                http_file_port: 0,
                plugin_sessions: vec![],
                last_seen: String::new(),
            },
            true,
            now() + INVITE_SECONDS,
        )
    }

    #[test]
    fn plugin_lan_sessions_sequence_and_retry_updates() {
        let mut room = room(1);
        assert!(room.append(Participant::Host, 0, json!(1), false).is_err());
        assert_eq!(room.respond(true), Ok(true));
        assert_eq!(room.respond(true), Ok(false));
        assert!(room.respond(false).is_err());
        assert!(room.append(Participant::Guest, 0, json!(1), false).is_err());
        room.append(Participant::Host, 0, json!(1), false).unwrap();
        room.append(Participant::Host, 0, json!(1), false).unwrap();
        assert!(room.append(Participant::Host, 0, json!(2), false).is_err());
        assert!(room
            .append(
                Participant::Guest,
                1,
                json!("x".repeat(MAX_ENTRY_BYTES)),
                false
            )
            .is_err());
        room.append(Participant::Guest, 1, json!({"any": "plugin data"}), true)
            .unwrap();
        assert!(room.append(Participant::Host, 2, json!(3), false).is_err());
        assert_eq!(
            room.position.entries,
            [json!(1), json!({"any": "plugin data"})]
        );
        assert_eq!(room.position.phase, Phase::Finished);
    }

    #[test]
    fn plugin_lan_sessions_isolate_identity_and_expire_invitations() {
        let mut expired = room(1);
        expired.expires_at = now() - 1;
        assert!(expired.respond(true).is_err());
        assert_eq!(expired.position.phase, Phase::Expired);
        let mut declined = room(1);
        declined.respond(false).unwrap();
        assert!(declined.respond(true).is_err());
        let id = declined.position.id;
        let mut rooms = Rooms::default();
        rooms.add(declined).unwrap();
        assert_eq!(rooms.add(room(1)).unwrap_err(), fail("LAN_BUSY"));
        assert!(rooms.room(&room(2).channel, id).is_err());
        assert!(rooms.room(&room(1).channel, id).is_ok());
    }

    #[test]
    fn plugin_lan_sessions_verify_signed_messages_over_tcp() {
        let sender = Database::open(Path::new(":memory:")).unwrap();
        let receiver = Database::open(Path::new(":memory:")).unwrap();
        let sender_id = sender.current_user_id().unwrap();
        let receiver_id = receiver.current_user_id().unwrap();
        let (sender_signing, sender_encryption) = sender.device_public_keys().unwrap();
        let (receiver_signing, receiver_encryption) = receiver.device_public_keys().unwrap();
        receiver
            .remember_device_keys(&sender_id, &sender_signing, &sender_encryption)
            .unwrap();
        sender
            .remember_device_keys(&receiver_id, &receiver_signing, &receiver_encryption)
            .unwrap();
        let mut room = room(1);
        let body = Request {
            from: sender_id.clone(),
            to: receiver_id.clone(),
            nonce: Uuid::new_v4(),
            channel: room.channel.clone(),
            action: Action::Respond {
                id: room.position.id,
                accept: true,
            },
        };
        let nonce = body.nonce;
        let signature = sender
            .sign_device_message(&signed_bytes("request", &body).unwrap())
            .unwrap();
        let request = serde_json::to_vec(&Signed { body, signature }).unwrap();
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let address = listener.local_addr().unwrap();
        let key = plugin_key(&sender,&receiver_id).unwrap();
        let server = std::thread::spawn(move || {
            let key = plugin_key(&receiver,&sender_id).unwrap();
            let (mut socket, _) = listener.accept().unwrap();
            let (kind, bytes) = frame::read(&mut socket).unwrap();
            assert_eq!(kind, frame::PLUGIN_SESSION);
            let bytes = frame::decrypt(kind,&bytes,&key).unwrap();
            let request: Signed<Request> = serde_json::from_slice(&bytes).unwrap();
            receiver
                .verify_device_message(
                    &sender_id,
                    &signed_bytes("request", &request.body).unwrap(),
                    &request.signature,
                )
                .unwrap();
            let Action::Respond { id, accept } = request.body.action else {
                panic!("unexpected action");
            };
            assert_eq!(id, room.position.id);
            room.respond(accept).unwrap();
            let body = Reply {
                nonce: request.body.nonce,
                result: Ok(Some(room.position)),
            };
            let signature = receiver
                .sign_device_message(&signed_bytes("reply", &body).unwrap())
                .unwrap();
            frame::send_bytes(
                &mut socket,
                frame::PLUGIN_SESSION,
                &serde_json::to_vec(&Signed { body, signature }).unwrap(),
                &key,
            )
            .unwrap();
        });
        let mut socket = TcpStream::connect(address).unwrap();
        frame::send_bytes(&mut socket, frame::PLUGIN_SESSION, &request, &key).unwrap();
        let reply = frame::receive_bytes(&mut socket,frame::PLUGIN_SESSION,&key).unwrap();
        let reply: Signed<Reply> = serde_json::from_slice(&reply).unwrap();
        sender
            .verify_device_message(
                &receiver_id,
                &signed_bytes("reply", &reply.body).unwrap(),
                &reply.signature,
            )
            .unwrap();
        assert_eq!(reply.body.nonce, nonce);
        assert_eq!(reply.body.result.unwrap().unwrap().phase, Phase::Playing);
        server.join().unwrap();
    }
}
