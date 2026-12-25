//! OpenMLS identity construction helpers.
//!
//! The BasicCredential is intentionally only a protocol-level identity
//! container. Callers must authenticate and attest the account/device binding
//! before publishing its KeyPackages or accepting it as a trusted peer.

use openmls::prelude::{BasicCredential, CredentialWithKey, Ciphersuite, KeyPackage, KeyPackageBundle, MlsGroup, MlsGroupCreateConfig};
use openmls_basic_credential::SignatureKeyPair;
use openmls_rust_crypto::OpenMlsRustCrypto;
use tls_codec::Serialize;

pub const MAX_IDENTITY_BYTES: usize = 255;
pub const MAX_KEY_PACKAGE_BYTES: usize = 24 * 1024;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum IdentityError {
    /// The supplied opaque account/device identity is empty or too large.
    InvalidIdentity,
    /// OpenMLS could not create the required Ed25519 signing key.
    KeyGenerationFailed,
    /// The provider rejected storage of the newly created signing key.
    KeyStorageFailed,
    /// OpenMLS could not initialize a local MLS group.
    GroupCreationFailed,
    /// Serialized KeyPackage bytes violate the shared relay boundary.
    InvalidKeyPackageSize,
    /// OpenMLS could not serialize the KeyPackage to TLS wire format.
    KeyPackageSerializationFailed,
}

/// Creates a local Ed25519 signing key and a BasicCredential for the pinned
/// MLS ciphersuite. This does not establish account ownership or peer trust.
pub fn create_basic_credential(
    provider: &OpenMlsRustCrypto,
    identity: &[u8],
) -> Result<(CredentialWithKey, SignatureKeyPair), IdentityError> {
    if identity.is_empty() || identity.len() > MAX_IDENTITY_BYTES {
        return Err(IdentityError::InvalidIdentity);
    }
    let suite = Ciphersuite::MLS_128_DHKEMX25519_AES128GCM_SHA256_Ed25519;
    let signer = SignatureKeyPair::new(suite.signature_algorithm())
        .map_err(|_| IdentityError::KeyGenerationFailed)?;
    signer.store(provider.storage()).map_err(|_| IdentityError::KeyStorageFailed)?;
    let credential = BasicCredential::new(identity.to_vec());
    Ok((CredentialWithKey {
        credential: credential.into(),
        signature_key: signer.public().into(),
    }, signer))
}

/// Serializes a built KeyPackage using the MLS TLS wire format and enforces
/// the exact byte limit shared with the authenticated API relay.
pub fn serialize_key_package(
    bundle: &KeyPackageBundle,
) -> Result<Vec<u8>, IdentityError> {
    let bytes = bundle.key_package()
        .tls_serialize_detached()
        .map_err(|_| IdentityError::KeyPackageSerializationFailed)?;
    validate_key_package_bytes(&bytes)?;
    Ok(bytes)
}

/// Validates serialized KeyPackage bytes before they cross the relay boundary.
pub fn validate_key_package_bytes(bytes: &[u8]) -> Result<(), IdentityError> {
    if bytes.is_empty() || bytes.len() > MAX_KEY_PACKAGE_BYTES {
        return Err(IdentityError::InvalidKeyPackageSize);
    }
    Ok(())
}

/// Builds a one-time-use KeyPackage for the shared application ciphersuite.
/// The caller must publish it only through the authenticated, gated relay.
pub fn build_key_package(
    provider: &OpenMlsRustCrypto,
    signer: &SignatureKeyPair,
    credential: CredentialWithKey,
) -> Result<KeyPackageBundle, IdentityError> {
    KeyPackage::builder()
        .build(
            Ciphersuite::MLS_128_DHKEMX25519_AES128GCM_SHA256_Ed25519,
            provider,
            signer,
            credential,
        )
        .map_err(|_| IdentityError::KeyGenerationFailed)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_empty_and_oversized_identity_before_key_generation() {
        let provider = OpenMlsRustCrypto::default();
        assert!(matches!(create_basic_credential(&provider, b""), Err(IdentityError::InvalidIdentity)));
        assert!(matches!(create_basic_credential(&provider, &vec![0; MAX_IDENTITY_BYTES + 1]), Err(IdentityError::InvalidIdentity)));
    }

    #[test]
    fn accepts_key_package_at_exact_size_limit() {
        assert!(validate_key_package_bytes(&vec![1; MAX_KEY_PACKAGE_BYTES]).is_ok());
    }

    #[test]
    fn accepts_identity_at_exact_size_limit() {
        let provider = OpenMlsRustCrypto::default();
        let (_credential, _signer) = create_basic_credential(&provider, &vec![b'x'; MAX_IDENTITY_BYTES]).unwrap();
    }

    #[test]
    fn rejects_empty_and_oversized_serialized_key_packages() {
        assert_eq!(validate_key_package_bytes(&[]), Err(IdentityError::InvalidKeyPackageSize));
        assert_eq!(validate_key_package_bytes(&vec![0; MAX_KEY_PACKAGE_BYTES + 1]), Err(IdentityError::InvalidKeyPackageSize));
        assert!(validate_key_package_bytes(&[1, 2, 3]).is_ok());
    }

    #[test]
    fn creates_a_signing_credential_for_a_bounded_identity() {
        let provider = OpenMlsRustCrypto::default();
        let (_credential, signer) = create_basic_credential(&provider, b"test-account:device-1").unwrap();
        let _ = signer; // Key material remains owned by the OpenMLS provider.
    }
}

/// Creates a new local MLS group with the shared application profile.
/// The returned group is in-memory until a production state store is integrated.
pub fn create_group(
    provider: &OpenMlsRustCrypto,
    signer: &SignatureKeyPair,
    credential: CredentialWithKey,
) -> Result<MlsGroup, IdentityError> {
    MlsGroup::new(provider, signer, &MlsGroupCreateConfig::default(), credential)
        .map_err(|_| IdentityError::GroupCreationFailed)
}
