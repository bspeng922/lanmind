use argon2::{Algorithm, Argon2, Params, Version};
use base64::{engine::general_purpose::STANDARD as B64, Engine};
use chacha20poly1305::{
    aead::AeadInPlace,
    KeyInit, XChaCha20Poly1305, XNonce,
};
use rand::{rngs::OsRng, RngCore};
use serde::{Deserialize, Serialize};
use zeroize::Zeroizing;

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Sealed {
    pub nonce: String,
    pub ciphertext: String,
}
#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Header {
    pub version: u32,
    pub vault_id: String,
    pub salt: String,
    pub memory_kib: u32,
    pub iterations: u32,
    pub parallelism: u32,
    pub wrapped_key: Sealed,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub hint: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub recovery_salt: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub recovery_wrapped_key: Option<Sealed>,
}

const RECOVERY_ALPHABET: &[u8; 32] = b"ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

pub fn generate_recovery_key() -> Zeroizing<String> {
    let mut raw = [0u8; 24];
    OsRng.fill_bytes(&mut raw);
    let mut out = String::with_capacity(34);
    out.push_str("LMVK");
    for (idx, byte) in raw.iter().enumerate() {
        if idx % 4 == 0 {
            out.push('-');
        }
        out.push(RECOVERY_ALPHABET[(byte & 0x1F) as usize] as char);
    }
    Zeroizing::new(out)
}

pub fn normalize_recovery_key(raw: &str) -> Zeroizing<String> {
    let cleaned: String = raw
        .chars()
        .filter(|c| !c.is_whitespace() && *c != '-')
        .map(|c| c.to_ascii_uppercase())
        .collect();
    Zeroizing::new(cleaned)
}

pub fn sanitize_hint(raw: Option<&str>) -> Result<Option<String>, String> {
    let Some(value) = raw else {
        return Ok(None);
    };
    let trimmed = value.trim();
    if trimmed.is_empty() {
        return Ok(None);
    }
    if trimmed.chars().count() > 200 {
        return Err("VAULT_HINT_LENGTH".into());
    }
    Ok(Some(trimmed.to_string()))
}
pub fn random_key() -> Zeroizing<[u8; 32]> {
    let mut key = Zeroizing::new([0; 32]);
    OsRng.fill_bytes(key.as_mut());
    key
}
pub fn derive(password: &str, salt: &[u8]) -> Result<Zeroizing<[u8; 32]>, String> {
    let params = Params::new(65536, 3, 1, Some(32)).map_err(|_| "VAULT_CRYPTO")?;
    let mut key = Zeroizing::new([0; 32]);
    Argon2::new(Algorithm::Argon2id, Version::V0x13, params)
        .hash_password_into(password.as_bytes(), salt, key.as_mut())
        .map_err(|_| "VAULT_CRYPTO")?;
    Ok(key)
}
pub fn seal(key: &[u8; 32], bytes: &[u8], aad: &[u8]) -> Result<Sealed, String> {
    seal_in_place(key, Zeroizing::new(bytes.to_vec()), aad)
}

pub fn seal_in_place(
    key: &[u8; 32], mut buffer: Zeroizing<Vec<u8>>, aad: &[u8],
) -> Result<Sealed, String> {
    let mut nonce = [0; 24];
    OsRng.fill_bytes(&mut nonce);
    let tag = XChaCha20Poly1305::new(key.into())
        .encrypt_in_place_detached(XNonce::from_slice(&nonce), aad, &mut buffer)
        .map_err(|_| "VAULT_CRYPTO")?;
    buffer.extend_from_slice(&tag);
    Ok(Sealed {
        nonce: B64.encode(nonce),
        ciphertext: B64.encode(&*buffer),
    })
}
pub fn open(key: &[u8; 32], sealed: &Sealed, aad: &[u8]) -> Result<Zeroizing<Vec<u8>>, String> {
    open_parts(key, &sealed.nonce, &sealed.ciphertext, aad)
}

pub fn open_parts(
    key: &[u8; 32], nonce: &str, ciphertext: &str, aad: &[u8],
) -> Result<Zeroizing<Vec<u8>>, String> {
    let mut decoded_nonce = [0; 24];
    if B64.decode_slice(nonce, &mut decoded_nonce).ok() != Some(decoded_nonce.len()) {
        return Err("VAULT_CORRUPT".into());
    }
    let mut buffer = Zeroizing::new(B64.decode(ciphertext).map_err(|_| "VAULT_CORRUPT")?);
    XChaCha20Poly1305::new(key.into())
        .decrypt_in_place(XNonce::from_slice(&decoded_nonce), aad, &mut *buffer)
        .map_err(|_| "VAULT_CORRUPT")?;
    Ok(buffer)
}
pub fn wrap(password: &str, vault_id: String, key: &[u8; 32]) -> Result<Header, String> {
    let mut salt = [0; 16];
    OsRng.fill_bytes(&mut salt);
    let wrapping = derive(password, &salt)?;
    let wrapped_key = seal(
        &wrapping,
        key,
        format!("lanmind-vault-key-v1:{vault_id}").as_bytes(),
    )?;
    Ok(Header {
        version: 1,
        vault_id,
        salt: B64.encode(salt),
        memory_kib: 65536,
        iterations: 3,
        parallelism: 1,
        wrapped_key,
        hint: None,
        recovery_salt: None,
        recovery_wrapped_key: None,
    })
}
pub fn wrap_recovery(
    recovery_key: &str,
    vault_id: &str,
    key: &[u8; 32],
) -> Result<(String, Sealed), String> {
    let normalized = normalize_recovery_key(recovery_key);
    if normalized.len() < 16 {
        return Err("VAULT_RECOVERY_KEY".into());
    }
    let mut salt = [0; 16];
    OsRng.fill_bytes(&mut salt);
    let wrapping = derive(&normalized, &salt)?;
    let wrapped = seal(
        &wrapping,
        key,
        format!("lanmind-vault-recovery-v1:{vault_id}").as_bytes(),
    )?;
    Ok((B64.encode(salt), wrapped))
}
pub fn unwrap_recovery(recovery_key: &str, header: &Header) -> Result<Zeroizing<[u8; 32]>, String> {
    if header.version != 1
        || header.memory_kib != 65536
        || header.iterations != 3
        || header.parallelism != 1
    {
        return Err("VAULT_FORMAT".into());
    }
    let (Some(salt_b64), Some(wrapped)) = (&header.recovery_salt, &header.recovery_wrapped_key)
    else {
        return Err("VAULT_NO_RECOVERY".into());
    };
    let normalized = normalize_recovery_key(recovery_key);
    if normalized.len() < 16 {
        return Err("VAULT_RECOVERY_KEY".into());
    }
    let salt = B64.decode(salt_b64).map_err(|_| "VAULT_CORRUPT")?;
    if salt.len() != 16 {
        return Err("VAULT_CORRUPT".into());
    }
    let wrapping = derive(&normalized, &salt)?;
    let bytes = open(
        &wrapping,
        wrapped,
        format!("lanmind-vault-recovery-v1:{}", header.vault_id).as_bytes(),
    )
    .map_err(|_| "VAULT_RECOVERY_KEY")?;
    let mut key = Zeroizing::new([0; 32]);
    if bytes.len() != 32 {
        return Err("VAULT_CORRUPT".into());
    }
    key.copy_from_slice(&bytes);
    Ok(key)
}
pub fn unwrap(password: &str, header: &Header) -> Result<Zeroizing<[u8; 32]>, String> {
    if header.version != 1
        || header.memory_kib != 65536
        || header.iterations != 3
        || header.parallelism != 1
    {
        return Err("VAULT_FORMAT".into());
    }
    let salt = B64.decode(&header.salt).map_err(|_| "VAULT_CORRUPT")?;
    if salt.len() != 16 {
        return Err("VAULT_CORRUPT".into());
    }
    let wrapping = derive(password, &salt)?;
    let bytes = open(
        &wrapping,
        &header.wrapped_key,
        format!("lanmind-vault-key-v1:{}", header.vault_id).as_bytes(),
    )
    .map_err(|_| "VAULT_PASSWORD")?;
    let mut key = Zeroizing::new([0; 32]);
    if bytes.len() != 32 {
        return Err("VAULT_CORRUPT".into());
    }
    key.copy_from_slice(&bytes);
    Ok(key)
}
