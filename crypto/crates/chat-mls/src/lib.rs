//! Shared MLS protocol boundary for the Chat application.
//!
//! This crate deliberately does not expose a "ready" encryption API yet.
//! OpenMLS is pinned here so native and Web adapters can be built against one
//! protocol implementation. Account/device credentials, durable storage,
//! group lifecycle and authenticated application-message handling are still
//! implementation work. Callers must keep messaging disabled until those
//! paths are implemented and tested.

#![forbid(unsafe_code)]

/// RFC 9420 MLS protocol version 1.0.
pub const MLS_PROTOCOL_VERSION: u16 = 1;

/// The selected interoperable ciphersuite is
/// MLS_128_DHKEMX25519_AES128GCM_SHA256_Ed25519 (IANA value 0x0001).
pub const MLS_CIPHERSUITE_ID: u16 = 0x0001;

/// Version of the Chat application's authenticated payload framing.
///
/// This is not an MLS version. It is reserved until the application framing
/// format is specified and covered by cross-platform test vectors.
pub const CHAT_ENVELOPE_VERSION: u16 = 1;

/// Platforms supported by the adapter design. Listing a platform here does
/// not imply that its build or runtime integration has passed validation.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TargetPlatform {
    Android,
    Ios,
    Web,
    Windows,
    Macos,
    Linux,
}

/// The engine intentionally reports itself as unavailable until the MLS
/// identity, storage, group and message lifecycle is fully wired.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum EngineStatus {
    NotIntegrated,
}

pub const fn engine_status() -> EngineStatus {
    EngineStatus::NotIntegrated
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn protocol_profile_is_pinned() {
        assert_eq!(MLS_PROTOCOL_VERSION, 1);
        assert_eq!(MLS_CIPHERSUITE_ID, 0x0001);
        assert_eq!(CHAT_ENVELOPE_VERSION, 1);
    }

    #[test]
    fn engine_does_not_claim_production_readiness() {
        assert_eq!(engine_status(), EngineStatus::NotIntegrated);
    }

    #[test]
    fn all_six_targets_have_explicit_adapter_slots() {
        let targets = [
            TargetPlatform::Android,
            TargetPlatform::Ios,
            TargetPlatform::Web,
            TargetPlatform::Windows,
            TargetPlatform::Macos,
            TargetPlatform::Linux,
        ];
        assert_eq!(targets.len(), 6);
    }
}
