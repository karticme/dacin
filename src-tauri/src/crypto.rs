use aes_gcm::aead::{Aead, Generate, KeyInit, Nonce};
use aes_gcm::Aes256Gcm;
use argon2::{Algorithm, Argon2, Params, Version};
use base64::Engine;

/// Argon2 settings used to derive every metadata key.
/// They are pinned explicitly so a future crate default change cannot alter derived keys
/// and lock users out of data encrypted with earlier releases.
const ARGON2_M_COST: u32 = 19 * 1024;
const ARGON2_T_COST: u32 = 2;
const ARGON2_P_COST: u32 = 1;
const ARGON2_OUTPUT_LEN: usize = 32;

pub(crate) fn aes_encrypt(key: &[u8; 32], plaintext: &[u8]) -> Result<(Vec<u8>, Vec<u8>), String> {
    let cipher = Aes256Gcm::new_from_slice(key).map_err(|e| format!("Invalid key: {e}"))?;
    let nonce =
        Nonce::<Aes256Gcm>::try_generate().map_err(|e| format!("Could not generate nonce: {e}"))?;
    let ciphertext = cipher
        .encrypt(&nonce, plaintext)
        .map_err(|e| format!("Encryption failed: {e}"))?;
    Ok((ciphertext, nonce.to_vec()))
}

pub(crate) fn aes_decrypt(key: &[u8; 32], ciphertext: &[u8], iv: &[u8]) -> Result<Vec<u8>, String> {
    let cipher = Aes256Gcm::new_from_slice(key).map_err(|e| format!("Invalid key: {e}"))?;
    let nonce = Nonce::<Aes256Gcm>::try_from(iv).map_err(|e| format!("Invalid nonce: {e}"))?;
    cipher
        .decrypt(&nonce, ciphertext)
        .map_err(|e| format!("Decryption failed: {e}"))
}

pub(crate) fn encrypt_b64(key: &[u8; 32], plaintext: &[u8]) -> Result<String, String> {
    let (ciphertext, iv) = aes_encrypt(key, plaintext)?;
    let mut combined = iv;
    combined.extend_from_slice(&ciphertext);
    Ok(crate::util::BASE64.encode(&combined))
}

pub(crate) fn decrypt_b64(key: &[u8; 32], encoded: &str) -> Result<Vec<u8>, String> {
    let combined = crate::util::BASE64
        .decode(encoded.as_bytes())
        .map_err(|e| format!("Base64 decode failed: {e}"))?;
    if combined.len() < 12 {
        return Err("Encrypted blob is too short".to_string());
    }
    let (iv, ciphertext) = combined.split_at(12);
    aes_decrypt(key, ciphertext, iv)
}

pub(crate) fn derive_key(secret: &str, salt_b64: &str) -> Result<[u8; 32], String> {
    let salt = crate::util::BASE64
        .decode(salt_b64.as_bytes())
        .map_err(|e| format!("Invalid salt: {e}"))?;
    let params = Params::new(
        ARGON2_M_COST,
        ARGON2_T_COST,
        ARGON2_P_COST,
        Some(ARGON2_OUTPUT_LEN),
    )
    .map_err(|e| format!("Invalid key derivation parameters: {e}"))?;
    let mut key = [0u8; 32];
    Argon2::new(Algorithm::Argon2id, Version::V0x13, params)
        .hash_password_into(secret.as_bytes(), &salt, &mut key)
        .map_err(|e| format!("Key derivation failed: {e}"))?;
    Ok(key)
}

/// 16 bytes from the operating system's secure random number generator.
pub(crate) fn generate_salt() -> Result<String, String> {
    let salt = <[u8; 16]>::try_generate().map_err(|e| format!("Could not generate salt: {e}"))?;
    Ok(crate::util::BASE64.encode(salt))
}

#[cfg(test)]
mod tests {
    use super::*;

    // Produced by the previous release (argon2 0.5.3 + aes-gcm 0.10.3).
    const LEGACY_SECRET: &str = "911234567890";
    const LEGACY_SALT_B64: &str = "BwcHBwcHBwcHBwcHBwcHBw==";
    const LEGACY_KEY_B64: &str = "AOVnlsdSE0ozQ43cjQHkI3luXs7Ob4eStuOSgheFbrE=";
    const LEGACY_BLOB_B64: &str =
        "UyPBwNwLRY+mutExbw/sBu9eL5NgYKe9EkOcYmTqpaBXbqBfy3JwVxq55v5wLA==";

    #[test]
    fn derives_the_same_key_as_previous_release() {
        let key = derive_key(LEGACY_SECRET, LEGACY_SALT_B64).unwrap();
        assert_eq!(crate::util::BASE64.encode(key), LEGACY_KEY_B64);
    }

    #[test]
    fn decrypts_data_encrypted_by_previous_release() {
        let key = derive_key(LEGACY_SECRET, LEGACY_SALT_B64).unwrap();
        let plain = decrypt_b64(&key, LEGACY_BLOB_B64).unwrap();
        assert_eq!(plain, b"dacin-verification");
    }

    #[test]
    fn salts_are_16_random_bytes() {
        let first = generate_salt().unwrap();
        let second = generate_salt().unwrap();
        assert_eq!(crate::util::BASE64.decode(&first).unwrap().len(), 16);
        assert_ne!(first, second);
    }

    #[test]
    fn round_trips_new_ciphertext() {
        let key = derive_key(LEGACY_SECRET, LEGACY_SALT_B64).unwrap();
        let encoded = encrypt_b64(&key, b"folder name").unwrap();
        assert_eq!(decrypt_b64(&key, &encoded).unwrap(), b"folder name");
    }
}
