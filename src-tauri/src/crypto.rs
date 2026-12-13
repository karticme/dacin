use aead_stream::{DecryptorBE32, EncryptorBE32};
use aes_gcm::aead::{Aead, Generate, KeyInit, Nonce};
use aes_gcm::Aes256Gcm;
use argon2::{Algorithm, Argon2, Params, Version};
use base64::Engine;
use std::io;
use tokio::io::{AsyncRead, AsyncReadExt, AsyncWrite, AsyncWriteExt};

/// Argon2 settings used to derive every metadata key.
/// They are pinned explicitly so a future crate default change cannot alter derived keys
/// and lock users out of data encrypted with earlier releases.
const ARGON2_M_COST: u32 = 19 * 1024;
const ARGON2_T_COST: u32 = 2;
const ARGON2_P_COST: u32 = 1;
const ARGON2_OUTPUT_LEN: usize = 32;

/// File contents are encrypted in chunks of this many bytes, each followed by its tag.
/// Changing it makes files uploaded earlier unreadable.
const FILE_CHUNK: usize = 64 * 1024;
const FILE_TAG: usize = 16;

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

/// A random key for one file. Never reuse it: `encrypt_file` relies on every file having its own.
pub(crate) fn generate_file_key() -> Result<[u8; 32], String> {
    <[u8; 32]>::try_generate().map_err(|e| format!("Could not generate a file key: {e}"))
}

/// How many bytes `encrypt_file` writes for a file of `size` bytes.
pub(crate) fn encrypted_file_size(size: u64) -> u64 {
    size + size.div_ceil(FILE_CHUNK as u64).max(1) * FILE_TAG as u64
}

/// Encrypts exactly `size` bytes of `reader` into `writer` with AES-256-GCM in the STREAM
/// construction, which also detects missing, extra and reordered chunks on decryption. The nonce
/// starts at zero, which is safe only because `key` is never used for another file.
pub(crate) async fn encrypt_file(
    key: &[u8; 32],
    size: u64,
    mut reader: impl AsyncRead + Unpin,
    mut writer: impl AsyncWrite + Unpin,
) -> io::Result<()> {
    let failed = |_| io::Error::other("Could not encrypt the file");
    let mut encryptor =
        EncryptorBE32::from_aead(Aes256Gcm::new(&(*key).into()), &Default::default());
    let mut chunk = vec![0; FILE_CHUNK];
    let mut left = size;
    while left > FILE_CHUNK as u64 {
        reader.read_exact(&mut chunk).await?;
        let encrypted = encryptor.encrypt_next(&chunk[..]).map_err(failed)?;
        writer.write_all(&encrypted).await?;
        left -= FILE_CHUNK as u64;
    }
    chunk.truncate(left as usize);
    reader.read_exact(&mut chunk).await?;
    let encrypted = encryptor.encrypt_last(&chunk[..]).map_err(failed)?;
    writer.write_all(&encrypted).await?;
    writer.shutdown().await
}

/// Reverses `encrypt_file` for a file that had `size` bytes. Fails when the data was changed, cut
/// short or encrypted with another key; whatever was written until then must be thrown away.
pub(crate) async fn decrypt_file(
    key: &[u8; 32],
    size: u64,
    mut reader: impl AsyncRead + Unpin,
    mut writer: impl AsyncWrite + Unpin,
) -> io::Result<()> {
    let failed = |_| io::Error::from(io::ErrorKind::InvalidData);
    let mut decryptor =
        DecryptorBE32::from_aead(Aes256Gcm::new(&(*key).into()), &Default::default());
    let mut chunk = vec![0; FILE_CHUNK + FILE_TAG];
    let mut left = size;
    while left > FILE_CHUNK as u64 {
        reader.read_exact(&mut chunk).await?;
        let decrypted = decryptor.decrypt_next(&chunk[..]).map_err(failed)?;
        writer.write_all(&decrypted).await?;
        left -= FILE_CHUNK as u64;
    }
    chunk.truncate(left as usize + FILE_TAG);
    reader.read_exact(&mut chunk).await?;
    let decrypted = decryptor.decrypt_last(&chunk[..]).map_err(failed)?;
    writer.write_all(&decrypted).await?;
    writer.shutdown().await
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

    async fn encrypted(key: &[u8; 32], data: &[u8]) -> Vec<u8> {
        let mut output = Vec::new();
        encrypt_file(key, data.len() as u64, data, &mut output)
            .await
            .unwrap();
        output
    }

    async fn decrypted(key: &[u8; 32], size: usize, data: &[u8]) -> io::Result<Vec<u8>> {
        let mut output = Vec::new();
        decrypt_file(key, size as u64, data, &mut output).await?;
        Ok(output)
    }

    #[tokio::test]
    async fn files_of_any_size_decrypt_back_and_have_the_announced_size() {
        let key = generate_file_key().unwrap();
        for size in [
            0,
            1,
            FILE_CHUNK - 1,
            FILE_CHUNK,
            FILE_CHUNK + 1,
            3 * FILE_CHUNK + 5,
        ] {
            let data: Vec<u8> = (0..size).map(|index| (index % 251) as u8).collect();
            let output = encrypted(&key, &data).await;
            assert_eq!(output.len() as u64, encrypted_file_size(size as u64));
            assert_eq!(decrypted(&key, size, &output).await.unwrap(), data);
        }
    }

    #[tokio::test]
    async fn a_changed_shortened_or_reordered_file_does_not_decrypt() {
        let key = generate_file_key().unwrap();
        let size = 2 * FILE_CHUNK + 1;
        let chunk = FILE_CHUNK + FILE_TAG;
        let output = encrypted(&key, &vec![7; size]).await;

        let mut changed = output.clone();
        changed[10] ^= 1;
        assert!(decrypted(&key, size, &changed).await.is_err());

        // Cut off at a chunk border, with and without a size that hides it.
        let cut = &output[..2 * chunk];
        assert!(decrypted(&key, size, cut).await.is_err());
        assert!(decrypted(&key, 2 * FILE_CHUNK, cut).await.is_err());

        let mut reordered = output.clone();
        reordered[..2 * chunk].rotate_left(chunk);
        assert!(decrypted(&key, size, &reordered).await.is_err());

        let other_key = generate_file_key().unwrap();
        assert!(decrypted(&other_key, size, &output).await.is_err());
    }

    #[tokio::test]
    async fn a_file_shorter_than_announced_is_an_error() {
        let key = generate_file_key().unwrap();
        let result = encrypt_file(&key, 10, &b"short"[..], &mut Vec::new()).await;
        assert_eq!(
            result.unwrap_err().kind(),
            std::io::ErrorKind::UnexpectedEof
        );
    }
}
