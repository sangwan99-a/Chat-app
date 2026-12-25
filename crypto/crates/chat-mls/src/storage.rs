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
    /// Group identifiers must be non-empty and within the protocol boundary.
    InvalidGroupId,
    /// Replay identifiers must be non-empty and bounded.
    InvalidEnvelopeId,
    /// Serialized MLS state is empty or exceeds the configured bound.
    InvalidStateSize,
    /// The monotonic revision cannot be incremented safely.
    RevisionOverflow,
    /// The backing store is unavailable or its synchronization failed.
    BackendUnavailable,
    /// Stored state failed its authenticated integrity check.
    IntegrityFailure,
    /// The store detected an attempt to restore an older committed revision.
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
    use std::collections::{HashMap, HashSet};
    use std::sync::{Arc, Mutex};

    #[derive(Default)]
    struct MemoryStore {
        groups: Mutex<HashMap<MlsGroupId, (u64, Vec<u8>)>>,
        processed: Mutex<HashSet<(MlsGroupId, Vec<u8>)>>,
    }

    impl MlsStateStore for MemoryStore {
        fn load_group(&self, group_id: &MlsGroupId) -> Result<Option<MlsGroupSnapshot>, StoreError> {
            let groups = self.groups.lock().map_err(|_| StoreError::BackendUnavailable)?;
            groups.get(group_id).map(|(revision, state)| {
                MlsGroupSnapshot::new(group_id.clone(), *revision, state.clone())
            }).transpose()
        }

        fn commit_group_state(
            &self,
            group_id: &MlsGroupId,
            expected_revision: u64,
            next_state: &[u8],
            processed_envelope_id: &[u8],
        ) -> Result<StoreCommitResult, StoreError> {
            validate_envelope_id(processed_envelope_id)?;
            if next_state.is_empty() || next_state.len() > MAX_GROUP_STATE_BYTES {
                return Err(StoreError::InvalidStateSize);
            }
            let mut groups = self.groups.lock().map_err(|_| StoreError::BackendUnavailable)?;
            let mut processed = self.processed.lock().map_err(|_| StoreError::BackendUnavailable)?;
            let marker = (group_id.clone(), processed_envelope_id.to_vec());
            if processed.contains(&marker) {
                return Ok(StoreCommitResult::AlreadyProcessed);
            }
            let next_revision = expected_revision.checked_add(1).ok_or(StoreError::RevisionOverflow)?;
            let current_revision = groups.get(group_id).map(|(revision, _)| *revision);
            // A missing group has exactly one valid initial precondition: revision 0.
            // Do not collapse a missing value into 0 before validating the caller's
            // expected revision, or an arbitrary revision could create a new group.
            match current_revision {
                None if expected_revision != 0 => {
                    return Ok(StoreCommitResult::RevisionConflict);
                }
                Some(current) if current != expected_revision => {
                    return Ok(StoreCommitResult::RevisionConflict);
                }
                _ => {}
            }
            // Both in-memory mutations are performed while both locks are held.
            // This is a test double only, not a production durable transaction.
            groups.insert(group_id.clone(), (next_revision, next_state.to_vec()));
            processed.insert(marker);
            Ok(StoreCommitResult::Committed)
        }

        fn has_processed_envelope(&self, group_id: &MlsGroupId, envelope_id: &[u8]) -> Result<bool, StoreError> {
            validate_envelope_id(envelope_id)?;
            let processed = self.processed.lock().map_err(|_| StoreError::BackendUnavailable)?;
            Ok(processed.contains(&(group_id.clone(), envelope_id.to_vec())))
        }

        fn delete_group(&self, group_id: &MlsGroupId) -> Result<(), StoreError> {
            let mut groups = self.groups.lock().map_err(|_| StoreError::BackendUnavailable)?;
            groups.remove(group_id);
            let mut processed = self.processed.lock().map_err(|_| StoreError::BackendUnavailable)?;
            processed.retain(|(id, _)| id != group_id);
            Ok(())
        }
    }

    #[test]
    fn accepts_group_id_at_exact_size_limit() {
        let id = MlsGroupId::new(vec![1; MAX_GROUP_ID_BYTES]).unwrap();
        assert_eq!(id.as_bytes().len(), MAX_GROUP_ID_BYTES);
    }

    #[test]
    fn rejects_empty_and_oversized_group_ids() {
        assert_eq!(MlsGroupId::new(vec![]), Err(StoreError::InvalidGroupId));
        assert_eq!(MlsGroupId::new(vec![1; MAX_GROUP_ID_BYTES + 1]), Err(StoreError::InvalidGroupId));
    }

    #[test]
    fn accepts_serialized_state_at_exact_size_limit() {
        let id = MlsGroupId::new(vec![3, 4]).unwrap();
        let state = vec![7; MAX_GROUP_STATE_BYTES];
        let snapshot = MlsGroupSnapshot::new(id, 0, state).unwrap();
        assert_eq!(snapshot.serialized_state().len(), MAX_GROUP_STATE_BYTES);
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
    fn group_id_debug_redacts_opaque_identifier() {
        let id = MlsGroupId::new(b"private-room-id".to_vec()).unwrap();
        let debug = format!("{id:?}");
        assert!(!debug.contains("private-room-id"));
        assert!(debug.contains("[opaque]"));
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

    #[test]
    fn state_and_replay_marker_commit_together_and_reject_duplicates() {
        let store = MemoryStore::default();
        let id = MlsGroupId::new(vec![7, 8]).unwrap();
        assert_eq!(store.commit_group_state(&id, 0, b"state-v1", b"envelope-1").unwrap(), StoreCommitResult::Committed);
        assert_eq!(store.load_group(&id).unwrap().unwrap().revision(), 1);
        assert!(store.has_processed_envelope(&id, b"envelope-1").unwrap());
        assert_eq!(store.commit_group_state(&id, 1, b"state-v2", b"envelope-1").unwrap(), StoreCommitResult::AlreadyProcessed);
        let snapshot = store.load_group(&id).unwrap().unwrap();
        assert_eq!(snapshot.revision(), 1);
        assert_eq!(snapshot.serialized_state(), b"state-v1");
    }

    #[test]
    fn compare_and_swap_rejects_stale_revision_without_mutation() {
        let store = MemoryStore::default();
        let id = MlsGroupId::new(vec![9]).unwrap();
        assert_eq!(store.commit_group_state(&id, 0, b"first", b"env-a").unwrap(), StoreCommitResult::Committed);
        assert_eq!(store.commit_group_state(&id, 0, b"stale", b"env-b").unwrap(), StoreCommitResult::RevisionConflict);
        let snapshot = store.load_group(&id).unwrap().unwrap();
        assert_eq!(snapshot.revision(), 1);
        assert_eq!(snapshot.serialized_state(), b"first");
        assert!(!store.has_processed_envelope(&id, b"env-b").unwrap());
    }

    #[test]
    fn concurrent_initial_commits_allow_only_one_winner() {
        let store = Arc::new(MemoryStore::default());
        let id = MlsGroupId::new(vec![13]).unwrap();
        let a_store = Arc::clone(&store);
        let a_id = id.clone();
        let a = std::thread::spawn(move || a_store.commit_group_state(&a_id, 0, b"state-a", b"env-a").unwrap());
        let b_store = Arc::clone(&store);
        let b_id = id.clone();
        let b = std::thread::spawn(move || b_store.commit_group_state(&b_id, 0, b"state-b", b"env-b").unwrap());
        let results = [a.join().unwrap(), b.join().unwrap()];
        assert_eq!(results.iter().filter(|r| **r == StoreCommitResult::Committed).count(), 1);
        assert_eq!(results.iter().filter(|r| **r == StoreCommitResult::RevisionConflict).count(), 1);
        assert_eq!(store.load_group(&id).unwrap().unwrap().revision(), 1);
    }

    #[test]
    fn rejects_nonzero_initial_revision_for_missing_group() {
        let store = MemoryStore::default();
        let id = MlsGroupId::new(vec![12]).unwrap();
        assert_eq!(store.commit_group_state(&id, 4, b"state", b"env-initial" ).unwrap(), StoreCommitResult::RevisionConflict);
        assert!(store.load_group(&id).unwrap().is_none());
        assert!(!store.has_processed_envelope(&id, b"env-initial").unwrap());
    }

    #[test]
    fn rejects_revision_overflow_without_writing_state_or_replay_marker() {
        let store = MemoryStore::default();
        let id = MlsGroupId::new(vec![11]).unwrap();
        assert_eq!(store.commit_group_state(&id, u64::MAX, b"state", b"env-overflow"), Err(StoreError::RevisionOverflow));
        assert!(store.load_group(&id).unwrap().is_none());
        assert!(!store.has_processed_envelope(&id, b"env-overflow").unwrap());
    }

    #[test]
    fn deleting_an_absent_group_is_idempotent() {
        let store = MemoryStore::default();
        let id = MlsGroupId::new(vec![23]).unwrap();
        assert!(store.delete_group(&id).is_ok());
        assert!(store.delete_group(&id).is_ok());
        assert!(store.load_group(&id).unwrap().is_none());
    }

    #[test]
    fn replay_markers_are_scoped_to_their_group() {
        let store = MemoryStore::default();
        let first = MlsGroupId::new(vec![21]).unwrap();
        let second = MlsGroupId::new(vec![22]).unwrap();
        store.commit_group_state(&first, 0, b"state-a", b"same-envelope").unwrap();
        assert!(store.has_processed_envelope(&first, b"same-envelope").unwrap());
        assert!(!store.has_processed_envelope(&second, b"same-envelope").unwrap());
        assert_eq!(store.commit_group_state(&second, 0, b"state-b", b"same-envelope").unwrap(), StoreCommitResult::Committed);
    }

    #[test]
    fn deleting_group_also_deletes_replay_markers() {
        let store = MemoryStore::default();
        let id = MlsGroupId::new(vec![10]).unwrap();
        store.commit_group_state(&id, 0, b"state", b"env-a").unwrap();
        store.delete_group(&id).unwrap();
        assert!(store.load_group(&id).unwrap().is_none());
        assert!(!store.has_processed_envelope(&id, b"env-a").unwrap());
    }

    #[test]
    fn accepts_only_zero_as_the_initial_revision() {

        let store = MemoryStore::default();
        let id = MlsGroupId::new(vec![31]).unwrap();
        assert_eq!(store.commit_group_state(&id, 0, b"initial", b"first").unwrap(), StoreCommitResult::Committed);
        assert_eq!(store.load_group(&id).unwrap().unwrap().revision(), 1);
    }


    #[test]
    fn stale_revision_does_not_consume_a_new_replay_marker() {

        let store = MemoryStore::default();
        let id = MlsGroupId::new(vec![32]).unwrap();
        store.commit_group_state(&id, 0, b"v1", b"first").unwrap();
        assert_eq!(store.commit_group_state(&id, 0, b"stale", b"second").unwrap(), StoreCommitResult::RevisionConflict);
        assert!(!store.has_processed_envelope(&id, b"second").unwrap());
        assert_eq!(store.load_group(&id).unwrap().unwrap().serialized_state(), b"v1");
    }


    #[test]
    fn rejects_empty_state_without_creating_group() {

        let store = MemoryStore::default();
        let id = MlsGroupId::new(vec![33]).unwrap();
        assert_eq!(store.commit_group_state(&id, 0, b"", b"empty-state"), Err(StoreError::InvalidStateSize));
        assert!(store.load_group(&id).unwrap().is_none());
        assert!(!store.has_processed_envelope(&id, b"empty-state").unwrap());
    }


    #[test]
    fn rejects_oversized_state_without_creating_group() {

        let store = MemoryStore::default();
        let id = MlsGroupId::new(vec![34]).unwrap();
        let oversized = vec![0; MAX_GROUP_STATE_BYTES + 1];
        assert_eq!(store.commit_group_state(&id, 0, &oversized, b"large-state"), Err(StoreError::InvalidStateSize));
        assert!(store.load_group(&id).unwrap().is_none());
        assert!(!store.has_processed_envelope(&id, b"large-state").unwrap());
    }


    #[test]
    fn rejects_empty_replay_id_before_mutation() {

        let store = MemoryStore::default();
        let id = MlsGroupId::new(vec![35]).unwrap();
        assert_eq!(store.commit_group_state(&id, 0, b"state", b""), Err(StoreError::InvalidEnvelopeId));
        assert!(store.load_group(&id).unwrap().is_none());
    }


    #[test]
    fn rejects_oversized_replay_id_before_mutation() {

        let store = MemoryStore::default();
        let id = MlsGroupId::new(vec![36]).unwrap();
        let marker = vec![0; MAX_ENVELOPE_ID_BYTES + 1];
        assert_eq!(store.commit_group_state(&id, 0, b"state", &marker), Err(StoreError::InvalidEnvelopeId));
        assert!(store.load_group(&id).unwrap().is_none());
    }


    #[test]
    fn duplicate_marker_preserves_original_group_state() {

        let store = MemoryStore::default();
        let id = MlsGroupId::new(vec![37]).unwrap();
        store.commit_group_state(&id, 0, b"original", b"one-time").unwrap();
        assert_eq!(store.commit_group_state(&id, 1, b"replacement", b"one-time").unwrap(), StoreCommitResult::AlreadyProcessed);
        let snapshot = store.load_group(&id).unwrap().unwrap();
        assert_eq!(snapshot.revision(), 1);
        assert_eq!(snapshot.serialized_state(), b"original");
    }


    #[test]
    fn same_replay_id_can_be_used_in_an_independent_group() {

        let store = MemoryStore::default();
        let a = MlsGroupId::new(vec![38]).unwrap();
        let b = MlsGroupId::new(vec![39]).unwrap();
        assert_eq!(store.commit_group_state(&a, 0, b"a", b"shared-id").unwrap(), StoreCommitResult::Committed);
        assert_eq!(store.commit_group_state(&b, 0, b"b", b"shared-id").unwrap(), StoreCommitResult::Committed);
    }


    #[test]
    fn successful_commits_increment_revision_monotonically() {
let store=MemoryStore::default(); let id=MlsGroupId::new(vec![40]).unwrap(); store.commit_group_state(&id,0,b"one",b"m1").unwrap(); assert_eq!(store.commit_group_state(&id,1,b"two",b"m2").unwrap(),StoreCommitResult::Committed); assert_eq!(store.load_group(&id).unwrap().unwrap().revision(),2);
    }


    #[test]
    fn second_stale_writer_cannot_overwrite_committed_state() {
let store=MemoryStore::default(); let id=MlsGroupId::new(vec![41]).unwrap(); store.commit_group_state(&id,0,b"winner",b"winner-id").unwrap(); assert_eq!(store.commit_group_state(&id,0,b"loser",b"loser-id").unwrap(),StoreCommitResult::RevisionConflict); assert_eq!(store.load_group(&id).unwrap().unwrap().serialized_state(),b"winner");
    }


    #[test]
    fn processed_marker_query_rejects_invalid_id() {
let store=MemoryStore::default(); let id=MlsGroupId::new(vec![42]).unwrap(); assert_eq!(store.has_processed_envelope(&id,&[]),Err(StoreError::InvalidEnvelopeId));
    }


    #[test]
    fn processed_marker_is_false_for_unseen_valid_id() {
let store=MemoryStore::default(); let id=MlsGroupId::new(vec![43]).unwrap(); assert!(!store.has_processed_envelope(&id,b"unseen").unwrap());
    }

    #[test]
    fn successful_commits_increment_revision_monotonically() {
        let store=MemoryStore::default(); let id=MlsGroupId::new(vec![40]).unwrap(); store.commit_group_state(&id,0,b"one",b"m1").unwrap(); assert_eq!(store.commit_group_state(&id,1,b"two",b"m2").unwrap(),StoreCommitResult::Committed); assert_eq!(store.load_group(&id).unwrap().unwrap().revision(),2);
    }

    #[test]
    fn second_stale_writer_cannot_overwrite_committed_state() {
        let store=MemoryStore::default(); let id=MlsGroupId::new(vec![41]).unwrap(); store.commit_group_state(&id,0,b"winner",b"winner-id").unwrap(); assert_eq!(store.commit_group_state(&id,0,b"loser",b"loser-id").unwrap(),StoreCommitResult::RevisionConflict); assert_eq!(store.load_group(&id).unwrap().unwrap().serialized_state(),b"winner");
    }

    #[test]
    fn processed_marker_query_rejects_invalid_id() {
        let store=MemoryStore::default(); let id=MlsGroupId::new(vec![42]).unwrap(); assert_eq!(store.has_processed_envelope(&id,&[]),Err(StoreError::InvalidEnvelopeId));
    }

    #[test]
    fn processed_marker_is_false_for_unseen_valid_id() {
        let store=MemoryStore::default(); let id=MlsGroupId::new(vec![43]).unwrap(); assert!(!store.has_processed_envelope(&id,b"unseen").unwrap());
    }

    #[test]
    fn delete_removes_group_snapshot() {
        let store=MemoryStore::default(); let id=MlsGroupId::new(vec![44]).unwrap(); store.commit_group_state(&id,0,b"state",b"event").unwrap(); store.delete_group(&id).unwrap(); assert!(store.load_group(&id).unwrap().is_none());
    }

    #[test]
    fn rejects_invalid_group_id_before_store_access() {
        assert_eq!(MlsGroupId::new(vec![]),Err(StoreError::InvalidGroupId)); assert_eq!(MlsGroupId::new(vec![0;MAX_GROUP_ID_BYTES+1]),Err(StoreError::InvalidGroupId));
    }

    #[test]
    fn delete_clears_processed_markers_before_reuse() {
        let store=MemoryStore::default(); let id=MlsGroupId::new(vec![45]).unwrap(); store.commit_group_state(&id,0,b"state",b"marker").unwrap(); store.delete_group(&id).unwrap(); assert!(!store.has_processed_envelope(&id,b"marker").unwrap());
    }

    #[test]
    fn state_snapshot_debug_redacts_serialized_bytes() {
        let id=MlsGroupId::new(b"opaque-id".to_vec()).unwrap(); let snapshot=MlsGroupSnapshot::new(id,7,b"private-state-bytes".to_vec()).unwrap(); let rendered=format!("{snapshot:?}"); assert!(!rendered.contains("private-state-bytes")); assert!(rendered.contains("[opaque]"));
    }

    #[test]
    fn snapshot_accessors_preserve_revision_and_state() {
        let id=MlsGroupId::new(vec![46]).unwrap(); let snapshot=MlsGroupSnapshot::new(id.clone(),9,b"opaque".to_vec()).unwrap(); assert_eq!(snapshot.group_id(),&id); assert_eq!(snapshot.revision(),9); assert_eq!(snapshot.serialized_state(),b"opaque");
    }

    #[test]
    fn replay_marker_is_not_consumed_when_group_revision_conflicts() {
        let store=MemoryStore::default(); let id=MlsGroupId::new(vec![47]).unwrap(); store.commit_group_state(&id,0,b"v1",b"first").unwrap(); assert_eq!(store.commit_group_state(&id,8,b"v2",b"new-marker").unwrap(),StoreCommitResult::RevisionConflict); assert!(!store.has_processed_envelope(&id,b"new-marker").unwrap());
    }

    #[test]
    fn commit_state_preserves_group_isolation() {
        let store=MemoryStore::default(); let a=MlsGroupId::new(vec![48]).unwrap(); let b=MlsGroupId::new(vec![49]).unwrap(); store.commit_group_state(&a,0,b"alpha",b"alpha-event").unwrap(); store.commit_group_state(&b,0,b"beta",b"beta-event").unwrap(); assert_eq!(store.load_group(&a).unwrap().unwrap().serialized_state(),b"alpha"); assert_eq!(store.load_group(&b).unwrap().unwrap().serialized_state(),b"beta");
    }

}
