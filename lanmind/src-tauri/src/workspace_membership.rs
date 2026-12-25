//! Administrator-managed membership. Discovery publishes device public keys;
//! targeted grants carry credentials encrypted for that device. Membership
//! changes are signed by individual devices with owner-issued delegation.
use crate::{db::Database, models::{Workspace, WorkspaceMember}};
use base64::{engine::general_purpose::STANDARD, Engine};
use chacha20poly1305::{aead::{Aead, KeyInit, Payload}, ChaCha20Poly1305, Nonce};
use ed25519_dalek::{Signature, Signer, SigningKey, VerifyingKey};
use rand::RngCore;
use rusqlite::{params, OptionalExtension};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use x25519_dalek::{PublicKey, StaticSecret};

fn bytes32(encoded: &str) -> Result<[u8; 32], String> {
    STANDARD.decode(encoded).map_err(|_| "无效的工作区凭据".to_string())?
        .try_into().map_err(|_| "无效的工作区凭据".into())
}
fn random_key() -> [u8; 32] { let mut key = [0; 32]; rand::rngs::OsRng.fill_bytes(&mut key); key }

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct MemberControl {
    pub workspace_id: String,
    pub user_id: String,
    pub role: String,
    pub active: bool,
    pub issuer_id: String,
    pub version: i64,
    authority: String,
    #[serde(default)]
    owner: String,
    #[serde(default)]
    subject_key: String,
    #[serde(default)]
    delegation: Option<Box<MemberControl>>,
    signature: String,
}
impl MemberControl {
    fn body(&self) -> Result<Vec<u8>, String> {
        serde_json::to_vec(&("lanmind-member-v6", &self.workspace_id, &self.user_id, &self.role, self.active,
            &self.issuer_id, self.version, &self.authority, &self.owner, &self.subject_key, &self.delegation)).map_err(|e| e.to_string())
    }
    fn verify(&self, expected: &str) -> Result<(), String> {
        if self.authority != expected || !matches!(self.role.as_str(), "owner" | "admin" | "member" | "guest") {
            return Err("工作区成员授权校验失败".into());
        }
        if self.owner.is_empty() || !(1..=9_007_199_254_740_991).contains(&self.version) { return Err("MEMBERSHIP_UPGRADE_REQUIRED".into()); }
        let signer = match &self.delegation {
            None if self.issuer_id == self.owner => expected,
            Some(grant) if grant.delegation.is_none() && grant.workspace_id == self.workspace_id
                && grant.owner == self.owner && grant.user_id == self.issuer_id && grant.active
                && grant.role == "admin" && self.active && matches!(self.role.as_str(), "guest" | "member") => {
                grant.verify(expected)?;
                &grant.subject_key
            }
            _ => return Err("工作区成员授权校验失败".into()),
        };
        verify(signer, &self.body()?, &self.signature)
    }
}

pub(crate) fn verify(public: &str, body: &[u8], signature: &str) -> Result<(), String> {
    let key = VerifyingKey::from_bytes(&bytes32(public)?).map_err(|_| "无效的设备签名公钥")?;
    let signature = STANDARD.decode(signature).map_err(|_| "设备签名校验失败")?;
    let signature = Signature::from_slice(&signature).map_err(|_| "设备签名校验失败")?;
    key.verify_strict(body, &signature).map_err(|_| "设备签名校验失败".into())
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct MemberDelivery {
    workspace: Workspace,
    control: MemberControl,
    sender_control: Option<MemberControl>,
    member_controls: Vec<MemberControl>,
    members: Vec<WorkspaceMember>,
    token: Option<String>,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct MembershipPacket {
    kind: String,
    pub sender_id: String,
    pub recipient_id: String,
    ephemeral_key: String,
    nonce: String,
    payload: String,
    signature: String,
    #[serde(skip)]
    delivery: Option<(String, i64)>,
}
impl MembershipPacket {
    fn confirmation_body(&self) -> Result<Vec<u8>, String> {
        serde_json::to_vec(&("lanmind-membership-received", &self.signature)).map_err(|error| error.to_string())
    }

    fn body(&self) -> Result<Vec<u8>, String> {
        serde_json::to_vec(&(&self.kind, &self.sender_id, &self.recipient_id,
            &self.ephemeral_key, &self.nonce, &self.payload)).map_err(|e| e.to_string())
    }
    fn cipher(shared: [u8; 32]) -> Result<ChaCha20Poly1305, String> {
        if shared == [0; 32] { return Err("无效的设备加密公钥".into()); }
        let key = Sha256::digest([b"lanmind-membership-v1:".as_slice(), &shared].concat());
        Ok(ChaCha20Poly1305::new(&key))
    }
}

impl Database {
    pub(crate) fn workspace_member_candidates(&self, operator: &str) -> Result<Vec<crate::models::User>, String> {
        let workspace = self.workspace_record()?;
        if workspace.owner_id != operator && !self.workspace_members(&workspace.id)?.iter().any(|m| m.user_id == operator && m.role == "admin" && m.status == "member") {
            return Err("只有工作区所有者或管理员可以添加成员".into());
        }
        let members = self.workspace_members(&workspace.id)?;
        Ok(self.users()?.into_iter().filter(|user| !members.iter().any(|m| m.user_id == user.id && m.status == "member")).collect())
    }

    fn workspace_secret_directory(&self) -> Result<std::path::PathBuf, String> {
        if let Some(path) = self.conn.path().filter(|path| !path.is_empty() && *path != ":memory:") {
            return Ok(std::path::Path::new(path).parent().unwrap_or(std::path::Path::new(".")).to_path_buf());
        }
        #[cfg(test)] {
            static DIRECTORY: std::sync::OnceLock<tempfile::TempDir> = std::sync::OnceLock::new();
            return Ok(DIRECTORY.get_or_init(|| {
                let directory = tempfile::tempdir().expect("test key directory");
                crate::local_password::protect("initialize", directory.path()).expect("test key initialization");
                directory
            }).path().to_path_buf());
        }
        #[cfg(not(test))] { Err("工作区凭据需要持久化数据库".into()) }
    }
    fn protect_workspace_secret(&self, value: &str) -> Result<String, String> {
        crate::local_password::protect(value, &self.workspace_secret_directory()?)
    }
    fn reveal_workspace_secret(&self, value: &str) -> Result<String, String> {
        crate::local_password::reveal(value, &self.workspace_secret_directory()?)
    }
    pub(crate) fn install_workspace_membership(&self) -> Result<(), String> {
        self.conn.execute_batch("CREATE TABLE IF NOT EXISTS workspace_device_keys(
            user_id TEXT PRIMARY KEY NOT NULL,signing_secret TEXT NOT NULL,encryption_secret TEXT NOT NULL);
            CREATE TABLE IF NOT EXISTS workspace_known_devices(user_id TEXT PRIMARY KEY NOT NULL,
            signing_public TEXT NOT NULL,encryption_public TEXT NOT NULL);
            CREATE TABLE IF NOT EXISTS workspace_management_keys(workspace_id TEXT PRIMARY KEY NOT NULL,
            public_key TEXT NOT NULL,protected_secret TEXT);
            CREATE TABLE IF NOT EXISTS workspace_member_controls(workspace_id TEXT NOT NULL,user_id TEXT NOT NULL,
            version INTEGER NOT NULL,payload_json TEXT NOT NULL,PRIMARY KEY(workspace_id,user_id));
            CREATE TABLE IF NOT EXISTS workspace_member_deliveries(workspace_id TEXT NOT NULL,user_id TEXT NOT NULL,
            version INTEGER NOT NULL,PRIMARY KEY(workspace_id,user_id));
        ").map_err(|e| e.to_string())?;
        self.conn.execute("UPDATE workspace_management_keys SET protected_secret=NULL WHERE protected_secret IS NOT NULL", []).map_err(|e|e.to_string())?;
        let user = self.current_user_id()?;
        let exists: bool = self.conn.query_row("SELECT EXISTS(SELECT 1 FROM workspace_device_keys WHERE user_id=?)", [&user], |r| r.get(0)).map_err(|e| e.to_string())?;
        if !exists {
            self.conn.execute("INSERT INTO workspace_device_keys VALUES(?,?,?)", params![user,
                self.protect_workspace_secret(&STANDARD.encode(random_key()))?, self.protect_workspace_secret(&STANDARD.encode(random_key()))?]).map_err(|e| e.to_string())?;
        }
        Ok(())
    }

    fn device_secrets(&self) -> Result<(SigningKey, StaticSecret), String> {
        let (signing, encryption): (String, String) = self.conn.query_row(
            "SELECT signing_secret,encryption_secret FROM workspace_device_keys WHERE user_id=?", [self.current_user_id()?],
            |r| Ok((r.get(0)?, r.get(1)?))).map_err(|e| e.to_string())?;
        Ok((self.open_device_signing_key(signing)?, StaticSecret::from(bytes32(&self.reveal_workspace_secret(&encryption)?)?)))
    }

    pub(crate) fn peer_transport_key(&self, peer: &str, salt: &[u8;32], info: &[u8]) -> Result<[u8;32], String> {
        let public: String = self.conn.query_row("SELECT encryption_public FROM workspace_known_devices WHERE user_id=?", [peer], |r|r.get(0)).map_err(|_|"Unknown peer")?;
        let shared = self.device_secrets()?.1.diffie_hellman(&PublicKey::from(bytes32(&public)?));
        if !shared.was_contributory() { return Err("Invalid peer key".into()); }
        let mut key = [0;32];
        hkdf::Hkdf::<Sha256>::new(Some(salt),shared.as_bytes()).expand(info,&mut key).map_err(|_|"Invalid session")?;
        Ok(key)
    }
    pub(crate) fn device_public_keys(&self) -> Result<(String, String), String> {
        let (signing, encryption) = self.device_secrets()?;
        Ok((STANDARD.encode(signing.verifying_key().to_bytes()), STANDARD.encode(PublicKey::from(&encryption).to_bytes())))
    }
    pub(crate) fn device_signing_key(&self) -> Result<SigningKey, String> {
        let secret = self.conn
            .prepare_cached("SELECT signing_secret FROM workspace_device_keys WHERE user_id=?")
            .map_err(|error| error.to_string())?
            .query_row([self.current_user_id()?], |row| row.get(0))
            .map_err(|error| error.to_string())?;
        self.open_device_signing_key(secret)
    }

    fn open_device_signing_key(&self, secret: String) -> Result<SigningKey, String> {
        // Check the stored value on every read so a replacement or restore can
        // never sign with the previous device key.
        let mut cached = self.device_signing_cache.borrow_mut();
        if let Some((_, key)) = cached.as_ref().filter(|(stored, _)| stored == &secret) {
            return Ok(key.clone());
        }
        let key = SigningKey::from_bytes(&bytes32(&self.reveal_workspace_secret(&secret)?)?);
        *cached = Some((secret, key.clone()));
        Ok(key)
    }

    pub(crate) fn sign_device_message(&self, body: &[u8]) -> Result<String, String> {
        Ok(STANDARD.encode(self.device_signing_key()?.sign(body).to_bytes()))
    }
    pub(crate) fn remember_device_keys(&self, user: &str, signing: &str, encryption: &str) -> Result<(), String> {
        bytes32(signing)?; bytes32(encryption)?;
        let previous: Option<(String, String)> = self.conn.query_row("SELECT signing_public,encryption_public FROM workspace_known_devices WHERE user_id=?",
            [user], |r| Ok((r.get(0)?, r.get(1)?))).optional().map_err(|e| e.to_string())?;
        if previous.is_some_and(|old| old != (signing.into(), encryption.into())) { return Err("设备身份已变化，请重新核实设备".into()); }
        self.conn.execute("INSERT OR IGNORE INTO workspace_known_devices VALUES(?,?,?)", params![user, signing, encryption]).map_err(|e| e.to_string())?;
        Ok(())
    }
    pub(crate) fn verify_actor(&self, user: &str, body: &[u8], signature: &str) -> Result<(), String> {
        if self.current_user_id()? == user {
            return verify(&STANDARD.encode(self.device_signing_key()?.verifying_key().to_bytes()), body, signature);
        }
        self.verify_device_message(user, body, signature)
    }
    pub(crate) fn verify_device_message(&self, user: &str, body: &[u8], signature: &str) -> Result<(), String> {
        let public: String = self.conn
            .prepare_cached("SELECT signing_public FROM workspace_known_devices WHERE user_id=?")
            .and_then(|mut statement| statement.query_row([user], |row| row.get(0)))
            .map_err(|_| "尚未验证此设备身份")?;
        verify(&public, body, signature)
    }

    fn member_control(&self, workspace: &str, user: &str) -> Result<Option<MemberControl>,String> {
        let raw: Option<String> = self.conn.query_row("SELECT payload_json FROM workspace_member_controls WHERE workspace_id=? AND user_id=?",
            params![workspace,user], |r|r.get(0)).optional().map_err(|e|e.to_string())?;
        raw.map(|raw|serde_json::from_str(&raw).map_err(|e|e.to_string())).transpose()
    }

    fn check_delegation(&self, control: &MemberControl) -> Result<(), String> {
        if let Some(grant) = &control.delegation {
            if let Some(latest) = self.member_control(&control.workspace_id, &control.issuer_id)? {
                if latest.version >= grant.version && latest.signature != grant.signature { return Err("管理授权已失效".into()); }
            }
            if let Some(previous) = self.member_control(&control.workspace_id, &control.user_id)? {
                if previous.signature != control.signature { return Err("已有成员只能由所有者变更".into()); }
            }
        }
        Ok(())
    }

    pub(crate) fn sign_member_control(&self, workspace: &Workspace, user: &str, role: &str, active: bool, operator: &str) -> Result<MemberControl, String> {
        if operator != self.current_user_id()? { return Err("身份不一致".into()); }
        let key = self.device_signing_key()?;
        let public = STANDARD.encode(key.verifying_key().to_bytes());
        let (authority,delegation) = if workspace.owner_id == operator {
            self.conn.execute("INSERT INTO workspace_management_keys VALUES(?,?,NULL) ON CONFLICT(workspace_id) DO UPDATE SET public_key=excluded.public_key,protected_secret=NULL",
                params![workspace.id,public]).map_err(|e|e.to_string())?;
            (public,None)
        } else {
            let grant = self.member_control(&workspace.id, operator)?.ok_or("请等待所有者授权")?;
            if grant.subject_key != public || grant.owner != workspace.owner_id || !grant.active || grant.role != "admin"
                || !active || role == "admin" || self.member_control(&workspace.id,user)?.is_some() {
                return Err("请由所有者变更已有成员、管理权限或撤销授权".into());
            }
            grant.verify(&grant.authority)?;
            (grant.authority.clone(),Some(Box::new(grant)))
        };
        let subject_key = self.conn.query_row("SELECT signing_public FROM workspace_known_devices WHERE user_id=?",[user],|r|r.get::<_,String>(0)).optional().map_err(|e|e.to_string())?.unwrap_or_default();
        if active && role == "admin" && subject_key.is_empty() { return Err("请先确认管理员设备身份".into()); }
        let previous: i64 = self.conn.query_row("SELECT COALESCE(MAX(version),0) FROM workspace_member_controls WHERE workspace_id=?", [&workspace.id], |r| r.get(0)).map_err(|e| e.to_string())?;
        let mut control = MemberControl { workspace_id: workspace.id.clone(), user_id: user.into(), role: role.into(), active,
            issuer_id: operator.into(), version: previous.checked_add(1).ok_or("Invalid authorization revision")?,
            authority, owner: workspace.owner_id.clone(), subject_key, delegation, signature:String::new() };
        control.signature = STANDARD.encode(key.sign(&control.body()?).to_bytes());
        self.store_member_control(&control)?;
        Ok(control)
    }

    // A changed admin certificate invalidates its delegation. Preserve members
    // already admitted by the owner in the same transaction as the role change.
    pub(crate) fn renew_delegated_members(&self, workspace: &Workspace, issuer: &str) -> Result<(), String> {
        let mut query = self.conn.prepare(
            "SELECT m.user_id,m.role FROM workspace_members m JOIN workspace_member_controls c
             ON c.workspace_id=m.workspace_id AND c.user_id=m.user_id
             WHERE m.workspace_id=? AND m.status='member' AND m.role IN ('member','guest')
             AND json_extract(c.payload_json,'$.issuerId')=? AND json_type(c.payload_json,'$.delegation')='object'",
        ).map_err(|e|e.to_string())?;
        let admitted = query.query_map(params![workspace.id,issuer], |r|Ok((r.get::<_,String>(0)?, r.get::<_,String>(1)?)))
            .map_err(|e|e.to_string())?.collect::<Result<Vec<_>,_>>().map_err(|e|e.to_string())?;
        for (user,role) in admitted {
            self.sign_member_control(workspace, &user, &role, true, &workspace.owner_id)?;
        }
        Ok(())
    }

    fn newer_member_control(&self, control: &MemberControl) -> Result<bool, String> {
        let Some(previous) = self.member_control(&control.workspace_id, &control.user_id)? else { return Ok(true); };
        // Independent invitations may use the same counter. An owner decision
        // supersedes an initial delegated invitation, never the reverse.
        if previous.delegation.is_some() && control.delegation.is_none() { return Ok(true); }
        if previous.version == control.version && previous.signature != control.signature {
            return Err("工作区成员授权版本冲突".into());
        }
        Ok(previous.version < control.version)
    }

    fn store_member_control(&self, control: &MemberControl) -> Result<(), String> {
        self.conn.execute("INSERT INTO workspace_member_controls VALUES(?,?,?,?) ON CONFLICT(workspace_id,user_id) DO UPDATE SET version=excluded.version,payload_json=excluded.payload_json WHERE excluded.version>workspace_member_controls.version
            OR (json_type(workspace_member_controls.payload_json,'$.delegation')='object' AND json_type(excluded.payload_json,'$.delegation')='null')",
            params![control.workspace_id, control.user_id, control.version, serde_json::to_string(control).map_err(|e| e.to_string())?]).map_err(|e| e.to_string())?;
        Ok(())
    }

    pub(crate) fn apply_member_control(&self, control: &MemberControl) -> Result<(), String> {
        let public: String = self.conn.query_row("SELECT public_key FROM workspace_management_keys WHERE workspace_id=?", [&control.workspace_id], |r| r.get(0)).map_err(|_| "工作区成员授权校验失败")?;
        let owner: String = self.conn.query_row("SELECT owner_id FROM workspaces WHERE id=?", [&control.workspace_id], |r| r.get(0)).map_err(|e| e.to_string())?;
        if control.user_id == owner || control.role == "owner" { return Err("不能修改或移除工作区所有者".into()); }
        if !self.newer_member_control(control)? { return Ok(()); }
        if control.owner != owner { return Err("MEMBERSHIP_UPGRADE_REQUIRED".into()); }
        control.verify(&public)?;
        self.check_delegation(control)?;
        self.store_member_control(control)?;
        if control.active {
            let now = chrono::Utc::now().to_rfc3339();
            self.conn.execute("INSERT INTO workspace_members VALUES(?,?,?,'member',?,?,?) ON CONFLICT(workspace_id,user_id) DO UPDATE SET role=excluded.role,status='member',reviewed_at=excluded.reviewed_at,reviewed_by=excluded.reviewed_by",
                params![control.workspace_id, control.user_id, control.role, now, now, control.issuer_id]).map_err(|e| e.to_string())?;
        } else {
            self.conn.execute("DELETE FROM workspace_members WHERE workspace_id=? AND user_id=?", params![control.workspace_id, control.user_id]).map_err(|e| e.to_string())?;
        }
        if control.user_id == self.current_user_id()? && (!control.active || control.role != "admin") {
            self.conn.execute("UPDATE workspace_management_keys SET protected_secret=NULL WHERE workspace_id=?", [&control.workspace_id]).map_err(|e| e.to_string())?;
        }
        Ok(())
    }

    /// Retried on discovery even while another workspace is active. A removed
    /// member receives only their signed revocation, with no workspace secret.
    pub(crate) fn membership_packets_for(&self, recipient: &str) -> Result<Vec<MembershipPacket>, String> {
        let current_user = self.current_user_id()?;
        let recipient_key: String = self.conn.query_row("SELECT encryption_public FROM workspace_known_devices WHERE user_id=?", [recipient], |r| r.get(0)).map_err(|e| e.to_string())?;
        let ids = self.conn.prepare("SELECT w.id FROM workspaces w JOIN workspace_members m ON m.workspace_id=w.id WHERE m.user_id=? AND m.status='member' AND m.role IN ('owner','admin')")
            .map_err(|e| e.to_string())?.query_map([&current_user], |r| r.get::<_, String>(0)).map_err(|e| e.to_string())?
            .collect::<Result<Vec<_>, _>>().map_err(|e| e.to_string())?;
        let mut result = Vec::new();
        for id in ids {
            let workspace: Workspace = self.conn.query_row("SELECT id,name,slug,logo,description,timezone,owner_id,created_at,updated_at FROM workspaces WHERE id=?", [&id], |r| Ok(Workspace {
                id:r.get(0)?,name:r.get(1)?,slug:r.get(2)?,logo:r.get(3)?,description:r.get(4)?,timezone:r.get(5)?,owner_id:r.get(6)?,created_at:r.get(7)?,updated_at:r.get(8)?,
            })).map_err(|e| e.to_string())?;
            let members = self.workspace_members(&id)?;
            let existing: Option<String> = self.conn.query_row("SELECT payload_json FROM workspace_member_controls WHERE workspace_id=? AND user_id=?", params![id, recipient], |r| r.get(0)).optional().map_err(|e| e.to_string())?;
            let control = if let Some(raw) = existing {
                let old: MemberControl = serde_json::from_str(&raw).map_err(|e|e.to_string())?;
                if old.owner.is_empty() || (current_user == workspace.owner_id && old.delegation.is_some()) {
                    if workspace.owner_id != current_user { continue; }
                    self.sign_member_control(&workspace, recipient, &old.role, old.active, &current_user)?
                } else { old }
            }
            else if let Some(member) = members.iter().find(|m| m.user_id == recipient && m.user_id != workspace.owner_id) {
                // Upgrade existing admitted members without turning discovery
                // into a join path. Only the owning device can initialize keys.
                if workspace.owner_id != current_user { continue; }
                self.sign_member_control(&workspace, recipient, &member.role, true, &current_user)?
            } else { continue; };
            if current_user != workspace.owner_id && (control.issuer_id != current_user
                || control.delegation.is_none() || self.check_delegation(&control).is_err()) { continue; }
            let token = if control.active { Some(self.conn.query_row("SELECT token FROM workspace_credentials WHERE workspace_id=?", [&id], |r| r.get(0)).map_err(|e| e.to_string())?) } else { None };
            let sender_control = if current_user != workspace.owner_id {
                let raw: String = self.conn.query_row("SELECT payload_json FROM workspace_member_controls WHERE workspace_id=? AND user_id=?", params![id, current_user], |r| r.get(0)).map_err(|e| e.to_string())?;
                Some(serde_json::from_str(&raw).map_err(|e| e.to_string())?)
            } else { None };
            let member_controls = self.conn.prepare("SELECT payload_json FROM workspace_member_controls WHERE workspace_id=?")
                .map_err(|e| e.to_string())?.query_map([&id], |r| r.get::<_, String>(0)).map_err(|e| e.to_string())?
                .map(|row| serde_json::from_str(&row.map_err(|e| e.to_string())?).map_err(|e| e.to_string())).collect::<Result<Vec<MemberControl>, String>>()?;
            let member_controls = member_controls.into_iter().filter(|c| c.owner == workspace.owner_id
                && c.authority == control.authority && self.check_delegation(c).is_ok()).collect();
            let delivery = MemberDelivery { workspace, control, sender_control, member_controls, members, token };
            let secret = StaticSecret::from(random_key());
            let shared = secret.diffie_hellman(&PublicKey::from(bytes32(&recipient_key)?)).to_bytes();
            let mut nonce = [0; 12]; rand::rngs::OsRng.fill_bytes(&mut nonce);
            let mut packet = MembershipPacket { kind:"workspaceMembership".into(), sender_id: current_user.clone(), recipient_id: recipient.into(),
                ephemeral_key:STANDARD.encode(PublicKey::from(&secret).to_bytes()), nonce:STANDARD.encode(nonce), payload:String::new(), signature:String::new(),
                delivery: delivery.control.active.then(|| (delivery.workspace.id.clone(), delivery.control.version)) };
            let aad = format!("{}:{}", packet.sender_id, packet.recipient_id);
            packet.payload = STANDARD.encode(MembershipPacket::cipher(shared)?.encrypt(Nonce::from_slice(&nonce), Payload {
                msg:&serde_json::to_vec(&delivery).map_err(|e| e.to_string())?, aad:aad.as_bytes(),
            }).map_err(|_| "无法加密工作区邀请")?);
            packet.signature = self.sign_device_message(&packet.body()?)?;
            result.push(packet);
        }
        Ok(result)
    }

    pub(crate) fn sign_membership_confirmation(&self, packet: &MembershipPacket) -> Result<String, String> {
        self.sign_device_message(&packet.confirmation_body()?)
    }

    pub(crate) fn record_membership_confirmation(&self, packet: &MembershipPacket, signature: &str) -> Result<(), String> {
        self.verify_device_message(&packet.recipient_id, &packet.confirmation_body()?, signature)?;
        if let Some((workspace, version)) = &packet.delivery {
            self.conn.execute(
                "INSERT INTO workspace_member_deliveries VALUES(?,?,?) ON CONFLICT(workspace_id,user_id)
                 DO UPDATE SET version=excluded.version WHERE excluded.version>workspace_member_deliveries.version",
                params![workspace, packet.recipient_id, version],
            ).map_err(|error| error.to_string())?;
        }
        Ok(())
    }

    pub(crate) fn workspace_member_deliveries(&self, workspace: &str, manager: &str) -> Result<std::collections::HashMap<String, bool>, String> {
        let mut query = self.conn.prepare(
            "SELECT c.user_id,COALESCE(d.version>=c.version,0)
             FROM workspace_member_controls c JOIN workspace_members m ON m.workspace_id=c.workspace_id AND m.user_id=c.user_id
             LEFT JOIN workspace_member_deliveries d ON d.workspace_id=c.workspace_id AND d.user_id=c.user_id
             WHERE c.workspace_id=? AND m.status='member' AND c.user_id<>? AND EXISTS (
                 SELECT 1 FROM workspace_members a WHERE a.workspace_id=c.workspace_id AND a.user_id=?
                 AND a.status='member' AND a.role IN ('admin','owner'))",
        ).map_err(|error| error.to_string())?;
        let rows = query.query_map(params![workspace, manager, manager], |row| Ok((row.get(0)?, row.get(1)?)))
            .map_err(|error| error.to_string())?;
        rows.collect::<Result<_, _>>().map_err(|error| error.to_string())
    }

    /// Returns the newly available workspace. Receiving never changes the
    /// current scope; a revocation switches only when its workspace is active.
    pub(crate) fn receive_membership_packet(&self, packet: &MembershipPacket) -> Result<Option<Workspace>, String> {
        if packet.kind != "workspaceMembership" || packet.recipient_id != self.current_user_id()? || packet.payload.len() > 512 * 1024 {
            return Err("工作区邀请接收者不匹配".into());
        }
        self.verify_device_message(&packet.sender_id, &packet.body()?, &packet.signature)?;
        let shared = self.device_secrets()?.1.diffie_hellman(&PublicKey::from(bytes32(&packet.ephemeral_key)?)).to_bytes();
        let nonce = STANDARD.decode(&packet.nonce).map_err(|_| "无效的工作区邀请")?;
        if nonce.len() != 12 { return Err("无效的工作区邀请".into()); }
        let ciphertext = STANDARD.decode(&packet.payload).map_err(|_| "无效的工作区邀请")?;
        let aad = format!("{}:{}", packet.sender_id, packet.recipient_id);
        let body = MembershipPacket::cipher(shared)?.decrypt(Nonce::from_slice(&nonce), Payload { msg:&ciphertext, aad:aad.as_bytes() }).map_err(|_| "工作区邀请认证失败")?;
        let delivery: MemberDelivery = serde_json::from_slice(&body).map_err(|e| e.to_string())?;
        let control = &delivery.control;
        if control.user_id != packet.recipient_id || control.workspace_id != delivery.workspace.id || control.role == "owner" {
            return Err("工作区邀请接收者不匹配".into());
        }
        if self.workspace_is_dissolved(&control.workspace_id)? { return Err("工作区已解散".into()); }
        let public: Option<String> = self.conn.query_row("SELECT public_key FROM workspace_management_keys WHERE workspace_id=?", [&control.workspace_id], |r| r.get(0)).optional().map_err(|e| e.to_string())?;
        let owner = &delivery.workspace.owner_id;
        if &control.owner != owner || !control.subject_key.is_empty() && control.subject_key != self.device_public_keys()?.0 {
            return Err("工作区成员身份不匹配".into());
        }
        let known_owner: Option<String> = self.conn.query_row("SELECT signing_public FROM workspace_known_devices WHERE user_id=?", [owner], |r|r.get(0)).optional().map_err(|e|e.to_string())?;
        // A v5 installation may replace the old shared authority only on direct delivery by the pinned owner.
        let direct = packet.sender_id == *owner;
        let expected = if direct { known_owner.as_deref().ok_or("尚未验证所有者设备")? }
            else { known_owner.as_deref().ok_or("请先核实工作区所有者设备")? };
        if public.as_deref().is_some_and(|k| k != expected) {
            let pinned = self.member_control(&control.workspace_id, &control.user_id)?.is_some_and(|c| !c.owner.is_empty());
            if !direct || pinned { return Err("工作区所有者不匹配".into()); }
        }
        control.verify(expected)?;
        self.check_delegation(control)?;
        // A roster alone cannot establish the sender's management rights: an
        // ordinary member can copy another recipient's valid grant from sync.
        if packet.sender_id != delivery.workspace.owner_id {
            let sender = delivery.sender_control.as_ref().ok_or("工作区成员授权校验失败")?;
            sender.verify(&control.authority)?;
            if sender.owner != *owner || sender.delegation.is_some() || control.issuer_id != packet.sender_id ||
                control.delegation.as_ref().is_none_or(|d|d.signature!=sender.signature) { return Err("管理员授权不匹配".into()); }
            self.verify_device_message(&packet.sender_id, &control.body()?, &control.signature)?;
            if sender.workspace_id != control.workspace_id || sender.user_id != packet.sender_id || !sender.active || sender.role != "admin" {
                return Err("工作区成员授权校验失败".into());
            }
            let latest: Option<(i64, String)> = self.conn.query_row("SELECT version,payload_json FROM workspace_member_controls WHERE workspace_id=? AND user_id=?", params![control.workspace_id, packet.sender_id], |r| Ok((r.get(0)?, r.get(1)?))).optional().map_err(|e| e.to_string())?;
            if let Some((version, raw)) = latest {
                let latest: MemberControl = serde_json::from_str(&raw).map_err(|e| e.to_string())?;
                if version > sender.version || !latest.active || latest.role != "admin" { return Err("工作区成员授权校验失败".into()); }
            }
        }
        if !delivery.members.iter().any(|m| m.user_id == packet.sender_id && m.workspace_id == control.workspace_id && m.status == "member" && matches!(m.role.as_str(),"owner"|"admin")) {
            return Err("只有工作区所有者或管理员可以添加成员".into());
        }
        // The device signature binds the complete roster and credentials, not
        // just the membership certificate, to the trusted sending manager.
        if !self.newer_member_control(control)? { return Ok(None); }
        self.workspace_transaction("receive_workspace_membership", || {
            let existing: Option<String> = self.conn.query_row("SELECT owner_id FROM workspaces WHERE id=?", [&control.workspace_id], |r| r.get(0)).optional().map_err(|e| e.to_string())?;
            if existing.as_ref().is_some_and(|owner| *owner != delivery.workspace.owner_id) { return Err("工作区所有者不匹配".into()); }
            if !control.active && existing.is_none() {
                self.conn.execute("INSERT OR IGNORE INTO workspace_management_keys VALUES(?,?,NULL)", params![control.workspace_id,control.authority]).map_err(|e| e.to_string())?;
                self.store_member_control(control)?;
                return Ok(None);
            }
            let ws = &delivery.workspace;
            if control.active {
                let token = delivery.token.as_deref().filter(|s| !s.is_empty()).ok_or("工作区凭据缺失")?;
                self.conn.execute("INSERT OR IGNORE INTO workspaces VALUES(?,?,?,?,?,?,?,?,?)", params![ws.id,ws.name,ws.slug,ws.logo,ws.description,ws.timezone,ws.owner_id,ws.created_at,ws.updated_at]).map_err(|e| e.to_string())?;
                self.conn.execute("INSERT INTO workspace_credentials VALUES(?,?) ON CONFLICT(workspace_id) DO UPDATE SET token=excluded.token", params![ws.id,token]).map_err(|e| e.to_string())?;
                for member in &delivery.members {
                    if member.workspace_id != ws.id || member.user_id == control.user_id { continue; }
                    // Only the owner signs a complete roster. Delegated grants carry signed controls.
                    if !direct && (member.user_id != ws.owner_id || member.role != "owner") { continue; }
                    // A roster snapshot must never restore a user whose newer
                    // signed removal was already observed on this device.
                    self.conn.execute("INSERT OR IGNORE INTO workspace_members SELECT ?,?,?,?,?,?,? WHERE NOT EXISTS(SELECT 1 FROM workspace_member_controls WHERE workspace_id=?1 AND user_id=?2)", params![member.workspace_id,member.user_id,member.role,member.status,member.requested_at,member.reviewed_at,member.reviewed_by]).map_err(|e| e.to_string())?;
                }
            }
            self.conn.execute("INSERT INTO workspace_management_keys VALUES(?,?,NULL) ON CONFLICT(workspace_id) DO UPDATE SET public_key=excluded.public_key,protected_secret=NULL", params![ws.id,control.authority]).map_err(|e| e.to_string())?;
            for other in &delivery.member_controls {
                if other.workspace_id != ws.id { return Err("工作区成员授权校验失败".into()); }
                if other.user_id != control.user_id { self.apply_member_control(other)?; }
            }
            self.apply_member_control(control)?;
            if !control.active && self.workspace_context()?.workspace_id == ws.id {
                let user = self.current_user_id()?;
                let next = match self.list_workspaces()?.into_iter().find(|w| w.id != ws.id) {
                    Some(next) => next,
                    None => self.create_workspace("我的工作区", None, None, &user)?,
                };
                self.switch_workspace(&next.id, &user)?;
            }
            Ok(if control.active && existing.is_none() { Some(ws.clone()) } else { None })
        })
    }
}

#[cfg(test)]
#[path = "workspace_membership_tests.rs"]
mod tests;
