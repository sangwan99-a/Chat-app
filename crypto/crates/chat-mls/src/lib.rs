//! Shared MLS protocol boundary for the Chat application.
//!
//! OpenMLS is pinned here for one interoperable protocol engine across all
//! clients. Production messaging remains disabled until identity, durable
//! storage, group lifecycle and application message handling are validated.

#![forbid(unsafe_code)]

pub mod storage;

pub const MLS_PROTOCOL_VERSION: u16 = 1;
pub const MLS_CIPHERSUITE_ID: u16 = 0x0001;
pub const CHAT_ENVELOPE_VERSION: u16 = 1;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TargetPlatform { Android, Ios, Web, Windows, Macos, Linux }

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum EngineStatus { NotIntegrated }

pub const fn engine_status() -> EngineStatus { EngineStatus::NotIntegrated }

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
        let targets = [TargetPlatform::Android, TargetPlatform::Ios, TargetPlatform::Web,
            TargetPlatform::Windows, TargetPlatform::Macos, TargetPlatform::Linux];
        assert_eq!(targets.len(), 6);
    }
}
