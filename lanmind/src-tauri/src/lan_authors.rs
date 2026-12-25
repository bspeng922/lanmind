//! The page signer authenticates the connection. Authors sign exact visible
//! projections independently so a relay never needs hidden fields.
use super::{signature_body, Database, Page, SyncOperation};
use rusqlite::{params, OptionalExtension};
use sha2::{Digest, Sha256};

pub(super) fn outgoing_operations(
    db: &Database,
    recipient: &str,
    operations: Vec<SyncOperation>,
) -> Result<(Vec<SyncOperation>, Vec<String>), String> {
    let local = db.current_user_id()?;
    let mut output = Vec::new();
    let mut proofs = Vec::new();
    for op in operations {
        if op.node_id == recipient {
            continue;
        }
        let body = signature_body("author", &(), &op)?;
        let digest = Sha256::digest(&body);
        let proof: Option<String> = db.conn.query_row(
            "SELECT proof FROM lan_sync_authors WHERE workspace_id=active_workspace_id() AND operation_id=? AND digest=?",
            params![op.id, if op.node_id == local { &[][..] } else { &digest[..] }], |row|row.get(0),
        ).optional().map_err(|e| e.to_string())?;
        let Some(proof) = proof else {
            // Unverified history and different projections stay local. A future
            // copy bearing an author proof requeues the operation.
            continue;
        };
        proofs.push(if op.node_id == local {
            db.sign_device_message(&body)?
        } else {
            proof
        });
        output.push(op);
    }
    Ok((output, proofs))
}

pub(super) fn accept_signed_operations(
    db: &Database,
    local: &str,
    peer: &str,
    page: &Page,
    operations: Vec<SyncOperation>,
) -> Result<Vec<SyncOperation>, String> {
    if operations.len() != page.proofs.len() {
        return Err("Missing LAN author proofs".into());
    }
    let ws = db.workspace_context()?.workspace_id;
    if page.operations != operations.len() || page.operations > super::PAGE_OPERATIONS {
        return Err("Invalid LAN operation count".into());
    }
    db.workspace_transaction("lan_verified_page", || {
        let mut verified=Vec::new();
        let mut ready=Vec::new();
        for (op,proof) in operations.into_iter().zip(&page.proofs) {
            db.validate_lan_identity(&op)?;
            if proof.is_empty() || proof.len()>128 || !crate::lan_sync::allows(page.cursor.value.receiver_features,&op.entity_type) {
                return Err("Invalid LAN operation scope".into());
            }
            let known=local==op.node_id || db.conn.query_row("SELECT EXISTS(SELECT 1 FROM workspace_known_devices WHERE user_id=?)",[&op.node_id],|row|row.get::<_,bool>(0)).map_err(|e|e.to_string())?;
            if !known {
                // Quarantine the exact projection. Neither this relay nor the
                // pending record can provide the missing author's trusted key.
                let raw=serde_json::to_string(&op).map_err(|e|e.to_string())?;
                db.check_pending_capacity(&op.id,raw.len())?;
                db.conn.execute("INSERT OR IGNORE INTO lan_sync_pending VALUES(?,?,'author',?,?)",params![ws,op.id,proof,raw]).map_err(|e|e.to_string())?;
                continue;
            }
            let body=signature_body("author",&(),&op)?;
            db.verify_actor(&op.node_id,&body,proof)?;
            verified.push((op.id.clone(),Sha256::digest(&body),proof.clone()));
            ready.push(op);
        }
        // Use spare room on small pages, including a reconnect with no changes.
        // Other dependency handlers must never consume unverified payloads.
        if page.bytes<=super::PAGE_BYTES as u64 && ready.len()<super::PAGE_OPERATIONS {
            let mut query=db.conn.prepare("SELECT p.operation_id,p.dependency_id,p.operation_json FROM lan_sync_pending p
                JOIN workspace_known_devices d ON d.user_id=json_extract(p.operation_json,'$.nodeId')
                WHERE p.workspace_id=active_workspace_id() AND p.dependency_type='author'
                AND (?1 OR json_extract(p.operation_json,'$.entityType') NOT IN ('chat_message','chat_group','group_announcement'))
                AND (?2 OR json_extract(p.operation_json,'$.entityType')<>'wiki_document')
                ORDER BY p.rowid LIMIT ?3").map_err(|e|e.to_string())?;
            let features=page.cursor.value.receiver_features;
            let mut rows=query.query(params![crate::lan_sync::allows(features,"chat_message"),crate::lan_sync::allows(features,"wiki_document"),super::PAGE_OPERATIONS-ready.len()]).map_err(|e|e.to_string())?;
            let mut remove=Vec::new();
            let mut consumed=0usize;
            while let Some(row)=rows.next().map_err(|e|e.to_string())? {
                let (id,proof,raw):(String,String,String)=(row.get(0).map_err(|e|e.to_string())?,row.get(1).map_err(|e|e.to_string())?,row.get(2).map_err(|e|e.to_string())?);
                if consumed>0 && consumed+raw.len()>super::PAGE_BYTES {break;}
                consumed+=raw.len();
                let op:SyncOperation=serde_json::from_str(&raw).map_err(|e|e.to_string())?;
                remove.push(id.clone());
                if ready.iter().any(|item|item.id==id) {continue;}
                let body=signature_body("author",&(),&op)?;
                let public:String=db.conn.query_row("SELECT signing_public FROM workspace_known_devices WHERE user_id=?",[&op.node_id],|r|r.get(0)).map_err(|e|e.to_string())?;
                if crate::workspace_membership::verify(&public,&body,&proof).is_err() {
                    db.conn.execute("INSERT OR IGNORE INTO lan_sync_rejections VALUES(?,?,'author_proof')",params![ws,id]).map_err(|e|e.to_string())?;
                    continue;
                }
                verified.push((id,Sha256::digest(&body),proof));
                ready.push(op);
            }
            drop(rows);
            for id in remove {
                db.conn.execute("DELETE FROM lan_sync_pending WHERE workspace_id=? AND operation_id=? AND dependency_type='author'",params![ws,id]).map_err(|e|e.to_string())?;
            }
        }
        let applied = db.accept_lan_page(local, peer, &page.cursor, ready)?;
        for (id, digest, proof) in verified {
            let inserted = db.conn.execute(
                "INSERT OR IGNORE INTO lan_sync_authors SELECT active_workspace_id(),?1,?2,?3
                 WHERE EXISTS(SELECT 1 FROM sync_operations WHERE workspace_id=active_workspace_id() AND id=?1)
                    OR EXISTS(SELECT 1 FROM lan_sync_pending WHERE workspace_id=active_workspace_id() AND operation_id=?1)",
                params![id,&digest[..],proof],
            ).map_err(|e|e.to_string())?;
            if inserted > 0 && !applied.iter().any(|op|op.id == id) {
                let recorded: bool = db.conn.query_row(
                    "SELECT EXISTS(SELECT 1 FROM sync_operations WHERE workspace_id=active_workspace_id() AND id=?)",
                    [&id], |row|row.get(0),
                ).map_err(|e|e.to_string())?;
                if recorded { db.requeue_lan_operation(&id)?; }
            }
        }
        Ok(applied)
    })
}
