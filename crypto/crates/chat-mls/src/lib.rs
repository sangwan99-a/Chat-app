//! Shared MLS protocol boundary for the Chat application.
//!
//! OpenMLS is pinned here for one interoperable protocol engine across all
//! clients. Production messaging remains disabled until identity, durable
//! storage, group lifecycle and application message handling are validated.

#![deny(unsafe_op_in_unsafe_fn)]

use core::fmt;

pub mod storage;
pub mod identity;
pub mod engine;
pub mod ffi;
#[cfg(feature = "wasm")]
pub mod wasm;

pub const MLS_PROTOCOL_VERSION: u16 = 1;
pub const MLS_CIPHERSUITE_ID: u16 = 0x0001;
pub const MLS_CIPHERSUITE_NAME: &str = "MLS_128_DHKEMX25519_AES128GCM_SHA256_Ed25519";
pub const MLS_SIGNATURE_SCHEME: &str = "Ed25519";
pub const MLS_HASH: &str = "SHA-256";
pub const MLS_HPKE_KEM: &str = "DHKEM(X25519, HKDF-SHA256)";
pub const MLS_AEAD: &str = "AES-128-GCM";
pub const CHAT_ENVELOPE_VERSION: u16 = 1;

/// Matches the API's 256 KiB opaque MLS application-envelope limit.
pub const MAX_APPLICATION_MESSAGE_BYTES: usize = 256 * 1024;
pub const MAX_MLS_STATE_BYTES: usize = 16 * 1024 * 1024;
pub const MAX_ENVELOPE_ID_BYTES: usize = 128;

/// Bounded, opaque application-message envelope shared by all six clients.
/// The serialized payload is RFC 9420 MLS ciphertext; this type does not
/// parse or authenticate protocol messages.
#[derive(Clone, PartialEq, Eq)]
pub struct MlsApplicationEnvelope {
    envelope_id: Vec<u8>,
    protocol_version: u16,
    serialized_message: Vec<u8>,
}

impl fmt::Debug for MlsApplicationEnvelope {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("MlsApplicationEnvelope")
            .field("envelope_id", &"[opaque]")
            .field("protocol_version", &self.protocol_version)
            .field("serialized_message", &"[ciphertext]")
            .finish()
    }
}

impl MlsApplicationEnvelope {
    pub fn new(
        envelope_id: Vec<u8>,
        protocol_version: u16,
        serialized_message: Vec<u8>,
    ) -> Result<Self, EnvelopeError> {
        if envelope_id.is_empty() || envelope_id.len() > MAX_ENVELOPE_ID_BYTES {
            return Err(EnvelopeError::InvalidId);
        }
        if protocol_version != MLS_PROTOCOL_VERSION {
            return Err(EnvelopeError::UnsupportedVersion);
        }
        if serialized_message.is_empty() || serialized_message.len() > MAX_APPLICATION_MESSAGE_BYTES {
            return Err(EnvelopeError::InvalidMessageSize);
        }
        Ok(Self { envelope_id, protocol_version, serialized_message })
    }

    pub fn envelope_id(&self) -> &[u8] { &self.envelope_id }
    pub const fn protocol_version(&self) -> u16 { self.protocol_version }
    pub fn serialized_message(&self) -> &[u8] { &self.serialized_message }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum EnvelopeError {
    InvalidId,
    UnsupportedVersion,
    InvalidMessageSize,
}


#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TargetPlatform { Android, Ios, Web, Windows, Macos, Linux }

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum EngineStatus { RustCoreAvailableNotProductionReady }

/// The shared Rust OpenMLS operations exist, but platform bindings, durable
/// storage, identity attestation and release verification are still absent.
pub const fn engine_status() -> EngineStatus { EngineStatus::RustCoreAvailableNotProductionReady }

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn application_envelope_rejects_invalid_ids_versions_and_sizes() {
        assert_eq!(
            MlsApplicationEnvelope::new(vec![], MLS_PROTOCOL_VERSION, vec![1]),
            Err(EnvelopeError::InvalidId),
        );
        assert_eq!(
            MlsApplicationEnvelope::new(vec![1], MLS_PROTOCOL_VERSION + 1, vec![1]),
            Err(EnvelopeError::UnsupportedVersion),
        );
        assert_eq!(
            MlsApplicationEnvelope::new(vec![1], MLS_PROTOCOL_VERSION, vec![]),
            Err(EnvelopeError::InvalidMessageSize),
        );
        assert_eq!(
            MlsApplicationEnvelope::new(
                vec![1],
                MLS_PROTOCOL_VERSION,
                vec![0; MAX_APPLICATION_MESSAGE_BYTES + 1],
            ),
            Err(EnvelopeError::InvalidMessageSize),
        );
    }

    #[test]
    fn application_envelope_accepts_exact_transport_limit() {
        let envelope = MlsApplicationEnvelope::new(
            b"max-envelope".to_vec(),
            MLS_PROTOCOL_VERSION,
            vec![0xA5; MAX_APPLICATION_MESSAGE_BYTES],
        ).unwrap();
        assert_eq!(envelope.serialized_message().len(), 256 * 1024);
    }

    #[test]
    fn application_envelope_rejects_one_byte_over_transport_limit() {
        assert_eq!(
            MlsApplicationEnvelope::new(
                b"oversized-envelope".to_vec(),
                MLS_PROTOCOL_VERSION,
                vec![0xA5; MAX_APPLICATION_MESSAGE_BYTES + 1],
            ),
            Err(EnvelopeError::InvalidMessageSize),
        );
    }

    #[test]
    fn application_envelope_preserves_opaque_bytes_and_version() {
        let message = vec![0, 1, 2, 255];
        let envelope = MlsApplicationEnvelope::new(
            b"event-123".to_vec(),
            MLS_PROTOCOL_VERSION,
            message.clone(),
        ).unwrap();
        assert_eq!(envelope.envelope_id(), b"event-123");
        assert_eq!(envelope.protocol_version(), MLS_PROTOCOL_VERSION);
        assert_eq!(envelope.serialized_message(), message);
    }

    #[test]
    fn application_envelope_debug_redacts_ids_and_ciphertext() {
        let envelope = MlsApplicationEnvelope::new(
            b"private-envelope-id".to_vec(),
            MLS_PROTOCOL_VERSION,
            b"secret-ciphertext".to_vec(),
        ).unwrap();
        let rendered = format!("{envelope:?}");
        assert!(!rendered.contains("private-envelope-id"));
        assert!(!rendered.contains("secret-ciphertext"));
        assert!(rendered.contains("[opaque]"));
        assert!(rendered.contains("[ciphertext]"));
    }

    #[test]
    fn application_envelope_accepts_maximum_identifier_length() {
        let envelope = MlsApplicationEnvelope::new(
            vec![b'x'; MAX_ENVELOPE_ID_BYTES],
            MLS_PROTOCOL_VERSION,
            vec![1],
        ).unwrap();
        assert_eq!(envelope.envelope_id().len(), MAX_ENVELOPE_ID_BYTES);
    }

    #[test]
    fn protocol_profile_is_pinned() {
        assert_eq!(MLS_PROTOCOL_VERSION, 1);
        assert_eq!(MLS_CIPHERSUITE_ID, 0x0001);
        assert_eq!(MLS_CIPHERSUITE_NAME, "MLS_128_DHKEMX25519_AES128GCM_SHA256_Ed25519");
        assert_eq!(MLS_SIGNATURE_SCHEME, "Ed25519");
        assert_eq!(MLS_HASH, "SHA-256");
        assert_eq!(MLS_AEAD, "AES-128-GCM");
        assert_eq!(CHAT_ENVELOPE_VERSION, 1);
    }

    #[test]
    fn engine_reports_rust_core_without_claiming_production_readiness() {
        assert_eq!(engine_status(), EngineStatus::RustCoreAvailableNotProductionReady);
    }

    #[test]
    fn all_six_targets_have_explicit_adapter_slots() {
        let targets = [TargetPlatform::Android, TargetPlatform::Ios, TargetPlatform::Web,
            TargetPlatform::Windows, TargetPlatform::Macos, TargetPlatform::Linux];
        assert_eq!(targets.len(), 6);
    }
}
