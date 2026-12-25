//! Durable MLS state-store contract.
//!
//! MLS group state and replay markers must be committed atomically. This
//! module defines the boundary only; no production platform store is wired.

use core::fmt;

pub const MAX_GROUP_STATE_BYTES: usize = 16 * 1024 * 1024;
pub const MAX_GROUP_ID_BYTES: usize = 255;
pub const MAX_ENVELOPE_ID_BYTES: usize = 128;

#[derive(Clone, PartialEq, Eq, Hash)]
pub struct MlsGroupId(Vec<u8>);

impl MlsGroupId {
    pub fn new(bytes: Vec<u8>) -> Result<Self, StoreError> {
        if bytes.is_empty() || bytes.len() > MAX_GROUP_ID_BYTES {
            return Err(StoreError::InvalidGroupId);
        }
        Ok(Self(bytes))
    }
    pub fn as_bytes(&self) -> &[u8] { &self.0 }
}

impl fmt::Debug for MlsGroupId {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_tuple("MlsGroupId").field(&"[opaque]").finish()
    }
}

#[derive(Clone, PartialEq, Eq)]
pub struct MlsGroupSnapshot {
    group_id: MlsGroupId,
    revision: u64,
    serialized_state: Vec<u8>,
}

impl MlsGroupSnapshot {
    pub fn new(group_id: MlsGroupId, revision: u64, serialized_state: Vec<u8>) -> Result<Self, StoreError> {
        if serialized_state.is_empty() || serialized_state.len() > MAX_GROUP_STATE_BYTES {
            return Err(StoreError::InvalidStateSize);
        }
        Ok(Self { group_id, revision, serialized_state })
    }
    pub fn group_id(&self) -> &MlsGroupId { &self.group_id }
    pub fn revision(&self) -> u64 { self.revision }
    pub fn serialized_state(&self) -> &[u8] { &self.serialized_state }
}

impl fmt::Debug for MlsGroupSnapshot {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("MlsGroupSnapshot")
            .field("group_id", &self.group_id)
            .field("revision", &self.revision)
            .field("serialized_state", &"[opaque]")
            .finish()
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum StoreCommitResult { Committed, RevisionConflict, AlreadyProcessed }

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum StoreError {
    InvalidGroupId,
    InvalidEnvelopeId,
    InvalidStateSize,
    RevisionOverflow,
    BackendUnavailable,
    IntegrityFailure,
    RollbackDetected,
}

pub trait MlsStateStore: Send + Sync {
    fn load_group(&self, group_id: &MlsGroupId) -> Result<Option<MlsGroupSnapshot>, StoreError>;
    fn commit_group_state(
        &self,
        group_id: &MlsGroupId,
        expected_revision: u64,
        next_state: &[u8],
        processed_envelope_id: &[u8],
    ) -> Result<StoreCommitResult, StoreError>;
    fn has_processed_envelope(&self, group_id: &MlsGroupId, envelope_id: &[u8]) -> Result<bool, StoreError>;
    fn delete_group(&self, group_id: &MlsGroupId) -> Result<(), StoreError>;
}

pub fn validate_envelope_id(envelope_id: &[u8]) -> Result<(), StoreError> {
    if envelope_id.is_empty() || envelope_id.len() > MAX_ENVELOPE_ID_BYTES {
        return Err(StoreError::InvalidEnvelopeId);
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_empty_and_oversized_group_ids() {
        assert_eq!(MlsGroupId::new(vec![]), Err(StoreError::InvalidGroupId));
        assert_eq!(MlsGroupId::new(vec![1; MAX_GROUP_ID_BYTES + 1]), Err(StoreError::InvalidGroupId));
    }

    #[test]
    fn rejects_empty_and_oversized_serialized_state() {
        let id = MlsGroupId::new(vec![1, 2, 3]).unwrap();
        assert!(matches!(MlsGroupSnapshot::new(id.clone(), 0, vec![]), Err(StoreError::InvalidStateSize)));
        assert!(matches!(MlsGroupSnapshot::new(id, 0, vec![0; MAX_GROUP_STATE_BYTES + 1]), Err(StoreError::InvalidStateSize)));
    }

    #[test]
    fn rejects_empty_and_oversized_replay_ids() {
        assert_eq!(validate_envelope_id(&[]), Err(StoreError::InvalidEnvelopeId));
        assert_eq!(validate_envelope_id(&vec![0; MAX_ENVELOPE_ID_BYTES + 1]), Err(StoreError::InvalidEnvelopeId));
        assert!(validate_envelope_id(b"opaque-envelope-id").is_ok());
    }

    #[test]
    fn debug_does_not_render_group_state_or_identifier() {
        let id = MlsGroupId::new(b"secret-group-id".to_vec()).unwrap();
        let snapshot = MlsGroupSnapshot::new(id, 4, b"secret-state".to_vec()).unwrap();
        let debug = format!("{snapshot:?}");
        assert!(!debug.contains("secret-group-id"));
        assert!(!debug.contains("secret-state"));
        assert!(debug.contains("[opaque]"));
    }
}
