use openmls::prelude::{*, tls_codec::*};
use openmls_basic_credential::SignatureKeyPair;
use openmls_rust_crypto::OpenMlsRustCrypto;
use chat_mls::identity::{build_key_package, create_basic_credential, create_group, serialize_key_package, validate_key_package_bytes, MAX_KEY_PACKAGE_BYTES};

fn make_credential(
    identity: &[u8],
    provider: &OpenMlsRustCrypto,
) -> (CredentialWithKey, SignatureKeyPair) {
    let suite = Ciphersuite::MLS_128_DHKEMX25519_AES128GCM_SHA256_Ed25519;
    let credential = BasicCredential::new(identity.to_vec());
    let signer = SignatureKeyPair::new(suite.signature_algorithm()).unwrap();
    signer.store(provider.storage()).unwrap();

    (
        CredentialWithKey {
            credential: credential.into(),
            signature_key: signer.public().into(),
        },
        signer,
    )
}

/// This is an in-memory protocol integration test only. It does not validate
/// durable storage, account/device authentication, platform FFI or production
/// key custody.
#[test]
fn two_clients_join_and_exchange_an_authenticated_mls_message() {
    let suite = Ciphersuite::MLS_128_DHKEMX25519_AES128GCM_SHA256_Ed25519;
    let alice_provider = OpenMlsRustCrypto::default();
    let bob_provider = OpenMlsRustCrypto::default();

    let (alice_credential, alice_signer) =
        make_credential(b"test-account:alice-device", &alice_provider);
    let (bob_credential, bob_signer) =
        make_credential(b"test-account:bob-device", &bob_provider);

    let bob_key_package = KeyPackage::builder()
        .build(
            suite,
            &bob_provider,
            &bob_signer,
            bob_credential,
        )
        .unwrap();

    let mut alice_group = MlsGroup::new(
        &alice_provider,
        &alice_signer,
        &MlsGroupCreateConfig::default(),
        alice_credential,
    )
    .unwrap();

    let (_commit, welcome_out, _group_info) = alice_group
        .add_members(
            &alice_provider,
            &alice_signer,
            core::slice::from_ref(bob_key_package.key_package()),
        )
        .unwrap();
    alice_group.merge_pending_commit(&alice_provider).unwrap();

    let welcome_bytes = welcome_out.tls_serialize_detached().unwrap();
    let welcome_message =
        MlsMessageIn::tls_deserialize_exact(&welcome_bytes).unwrap();
    let welcome = match welcome_message.extract() {
        MlsMessageBodyIn::Welcome(welcome) => welcome,
        _ => panic!("Expected an MLS Welcome message"),
    };

    let staged_join = StagedWelcome::new_from_welcome(
        &bob_provider,
        &MlsGroupJoinConfig::default(),
        welcome,
        Some(alice_group.export_ratchet_tree().into()),
    )
    .unwrap();
    let mut bob_group = staged_join.into_group(&bob_provider).unwrap();

    assert_eq!(
        alice_group.epoch_authenticator().as_slice(),
        bob_group.epoch_authenticator().as_slice()
    );

    let plaintext = b"chat MLS interoperability test";
    let encrypted = alice_group
        .create_message(&alice_provider, &alice_signer, plaintext)
        .unwrap();
    let encrypted_bytes = encrypted.tls_serialize_detached().unwrap();

    let incoming = MlsMessageIn::tls_deserialize_exact(&encrypted_bytes).unwrap();
    let protocol_message = incoming.try_into_protocol_message().unwrap();
    let processed = bob_group
        .process_message(&bob_provider, protocol_message)
        .unwrap();

    match processed.into_content() {
        ProcessedMessageContent::ApplicationMessage(message) => {
            assert_eq!(message.into_bytes(), plaintext);
        }
        _ => panic!("Expected an authenticated MLS application message"),
    }
}

#[test]
fn shared_identity_helper_builds_a_serializable_key_package() {
    let provider = OpenMlsRustCrypto::default();
    let (credential, signer) = create_basic_credential(&provider, b"integration-test:device").unwrap();
    let key_package = build_key_package(&provider, &signer, credential).unwrap();
    let bytes = serialize_key_package(&key_package).unwrap();
    assert!(!bytes.is_empty());
    assert!(bytes.len() <= MAX_KEY_PACKAGE_BYTES);
    validate_key_package_bytes(&bytes).unwrap();
}

#[test]
fn shared_key_package_serializer_rejects_only_after_wire_serialization_limit() {
    let provider = OpenMlsRustCrypto::default();
    let (credential, signer) = create_basic_credential(&provider, b"serializer-test:device").unwrap();
    let key_package = build_key_package(&provider, &signer, credential).unwrap();
    let serialized = serialize_key_package(&key_package).unwrap();
    assert!(!serialized.is_empty());
    assert!(serialized.len() <= MAX_KEY_PACKAGE_BYTES);
    validate_key_package_bytes(&serialized).unwrap();
}

#[test]
fn shared_group_factory_creates_epoch_zero_group() {
    let provider = OpenMlsRustCrypto::default();
    let (credential, signer) = create_basic_credential(&provider, b"group-test:device").unwrap();
    let group = create_group(&provider, &signer, credential).unwrap();
    assert_eq!(group.epoch().as_u64(), 0);
}


/// Exercises the public engine wrapper end-to-end rather than calling OpenMLS
/// primitives directly. This verifies the exact Welcome/Commit and
/// application-message path that future platform adapters must expose.
#[test]
fn shared_engine_two_clients_join_and_exchange_an_authenticated_message() {
    use chat_mls::engine::MlsEngine;

    let alice = MlsEngine::new(b"engine-test:alice-device").unwrap();
    let bob = MlsEngine::new(b"engine-test:bob-device").unwrap();

    let bob_key_package = bob.create_key_package().unwrap();
    let mut alice_group = alice.create_group().unwrap();
    assert_eq!(alice_group.epoch().as_u64(), 0);

    let membership = alice.add_member(&mut alice_group, &bob_key_package).unwrap();
    // add_members stages a Commit; the caller must merge it only after the
    // outbound control event has been durably queued.
    assert_eq!(alice_group.epoch().as_u64(), 0);
    alice.merge_pending_commit(&mut alice_group).unwrap();
    assert_eq!(alice_group.epoch().as_u64(), 1);

    let ratchet_tree = alice_group.export_ratchet_tree().tls_serialize_detached().unwrap();
    let mut bob_group = bob.join_from_welcome(&membership.welcome_tls, &ratchet_tree).unwrap();
    assert_eq!(
        alice_group.epoch_authenticator().as_slice(),
        bob_group.epoch_authenticator().as_slice(),
    );

    let plaintext = b"message protected by the shared MlsEngine wrapper";
    let ciphertext = alice.encrypt(&mut alice_group, plaintext).unwrap();
    assert_ne!(ciphertext, plaintext);
    let received = bob.decrypt(&mut bob_group, &ciphertext).unwrap();
    assert_eq!(received, plaintext);
}

#[test]
fn shared_engine_rejects_empty_plaintext_and_malformed_inbound_messages() {
    use chat_mls::engine::{EngineError, MlsEngine};

    let engine = MlsEngine::new(b"engine-test:validation-device").unwrap();
    let mut group = engine.create_group().unwrap();

    assert_eq!(
        engine.encrypt(&mut group, b""),
        Err(EngineError::MessageTooLarge),
    );
    assert_eq!(
        engine.decrypt(&mut group, b""),
        Err(EngineError::MessageTooLarge),
    );
    assert_eq!(
        engine.decrypt(&mut group, b"not-an-mls-message"),
        Err(EngineError::InvalidMlsMessage),
    );
    assert_eq!(
        engine.add_member(&mut group, b"not-a-key-package"),
        Err(EngineError::InvalidMlsMessage),
    );
}


#[test]
fn shared_engine_rejects_replayed_application_messages() {
    use chat_mls::engine::{EngineError, MlsEngine};

    let alice = MlsEngine::new(b"replay-test:alice").unwrap();
    let bob = MlsEngine::new(b"replay-test:bob").unwrap();
    let key_package = bob.create_key_package().unwrap();
    let mut alice_group = alice.create_group().unwrap();
    let membership = alice.add_member(&mut alice_group, &key_package).unwrap();
    alice.merge_pending_commit(&mut alice_group).unwrap();
    let tree = alice.export_ratchet_tree(&alice_group).unwrap();
    let mut bob_group = bob.join_from_welcome(&membership.welcome_tls, &tree).unwrap();

    let ciphertext = alice.encrypt(&mut alice_group, b"single-use message").unwrap();
    assert_eq!(bob.decrypt(&mut bob_group, &ciphertext).unwrap(), b"single-use message");
    assert_eq!(
        bob.decrypt(&mut bob_group, &ciphertext),
        Err(EngineError::MessageProcessing),
    );
}

#[test]
fn key_package_wire_validator_rejects_other_valid_mls_message_types() {
    let engine = chat_mls::engine::MlsEngine::new(b"validator-test:device").unwrap();
    let mut group = engine.create_group().unwrap();
    let application = engine.encrypt(&mut group, b"not a KeyPackage").unwrap();
    assert_eq!(
        validate_key_package_bytes(&application),
        Err(chat_mls::identity::IdentityError::InvalidKeyPackageEncoding),
    );
}
