use sha2::{Digest, Sha256};

pub fn hash_recovery_code(code: &str) -> String {
    let mut hasher = Sha256::new();
    hasher.update(code.trim().to_uppercase().as_bytes());
    hex::encode(hasher.finalize())
}

pub fn verify_recovery_code(code: &str, expected_hash: &str) -> bool {
    hash_recovery_code(code) == expected_hash
}

pub fn generate_recovery_code() -> String {
    let raw = uuid::Uuid::new_v4().to_string().replace('-', "").to_uppercase();
    format!("FF-{}-{}-{}", &raw[0..4], &raw[4..8], &raw[8..12])
}
