import 'dart:typed_data';

/// Public prekey material returned by the API. All byte arrays are public;
/// private key material must remain inside the selected crypto provider.
class E2eePublicKeyBundle {
  E2eePublicKeyBundle({
    required this.accountId,
    required this.deviceId,
    required Uint8List identityKey,
    required Uint8List signedPreKey,
    required this.signedPreKeyId,
    required Uint8List signedPreKeySignature,
    Uint8List? oneTimePreKey,
    this.oneTimePreKeyId,
  })  : identityKey = Uint8List.fromList(identityKey),
        signedPreKey = Uint8List.fromList(signedPreKey),
        signedPreKeySignature = Uint8List.fromList(signedPreKeySignature),
        oneTimePreKey =
            oneTimePreKey == null ? null : Uint8List.fromList(oneTimePreKey) {
    _requireIdentifier(accountId, 'accountId');
    _requireIdentifier(deviceId, 'deviceId');
    if (signedPreKeyId < 0) {
      throw ArgumentError.value(signedPreKeyId, 'signedPreKeyId');
    }
    if (this.identityKey.isEmpty ||
        this.signedPreKey.isEmpty ||
        this.signedPreKeySignature.isEmpty) {
      throw ArgumentError('Public identity, signed prekey and signature are required.');
    }
    if ((this.oneTimePreKey == null) != (oneTimePreKeyId == null)) {
      throw ArgumentError('One-time prekey bytes and ID must be supplied together.');
    }
    if (oneTimePreKeyId != null && oneTimePreKeyId! < 0) {
      throw ArgumentError.value(oneTimePreKeyId, 'oneTimePreKeyId');
    }
    if (this.oneTimePreKey != null && this.oneTimePreKey!.isEmpty) {
      throw ArgumentError('One-time prekey cannot be empty.');
    }
  }

  final String accountId;
  final String deviceId;
  final Uint8List identityKey;
  final Uint8List signedPreKey;
  final int signedPreKeyId;
  final Uint8List signedPreKeySignature;
  final Uint8List? oneTimePreKey;
  final int? oneTimePreKeyId;
}

/// Ciphertext envelope accepted by the transport layer. The transport must
/// never infer content type, decode plaintext or modify ciphertext bytes.
class E2eeCiphertextEnvelope {
  E2eeCiphertextEnvelope({
    required this.envelopeId,
    required this.protocolVersion,
    required Uint8List ciphertext,
  }) : ciphertext = Uint8List.fromList(ciphertext) {
    _requireIdentifier(envelopeId, 'envelopeId');
    if (protocolVersion < 1) {
      throw ArgumentError.value(protocolVersion, 'protocolVersion');
    }
    if (this.ciphertext.isEmpty) {
      throw ArgumentError('Ciphertext cannot be empty.');
    }
  }

  final String envelopeId;
  final int protocolVersion;
  final Uint8List ciphertext;
}

/// A snapshot of opaque ratchet/session state. It must only be interpreted by
/// the crypto implementation that created it.
class E2eeSessionSnapshot {
  E2eeSessionSnapshot({
    required this.sessionId,
    required this.revision,
    required Uint8List opaqueState,
  }) : opaqueState = Uint8List.fromList(opaqueState) {
    _requireIdentifier(sessionId, 'sessionId');
    if (revision < 0) throw ArgumentError.value(revision, 'revision');
    if (this.opaqueState.isEmpty) {
      throw ArgumentError('Session state cannot be empty.');
    }
  }

  final String sessionId;
  final int revision;
  final Uint8List opaqueState;
}

/// Result of an atomic compare-and-swap commit. The store must atomically
/// persist the next ratchet state and the processed-envelope marker.
enum E2eeCommitResult {
  committed,
  revisionConflict,
  alreadyProcessed,
}

/// Required persistence contract for a Double Ratchet session.
///
/// Implementations MUST provide durable, atomic compare-and-swap semantics:
/// the new state and processed envelope ID commit together or neither does.
/// A plain key-value secure-storage adapter is not a conforming implementation.
abstract interface class E2eeSessionStore {
  Future<E2eeSessionSnapshot?> read(String sessionId);

  Future<E2eeCommitResult> commit({
    required String sessionId,
    required int expectedRevision,
    required Uint8List nextOpaqueState,
    required String processedEnvelopeId,
  });

  Future<bool> hasProcessedEnvelope({
    required String sessionId,
    required String envelopeId,
  });

  Future<void> delete(String sessionId);
}

/// Platform-independent contract for an audited Signal-compatible provider.
/// There is intentionally no production implementation registered yet.
abstract interface class E2eeEngine {
  Future<E2eePublicKeyBundle> createOrLoadDeviceBundle({
    required String accountId,
    required String deviceId,
  });

  /// Verifies the signed prekey and establishes a session. Implementations
  /// must not silently trust an unverified peer identity.
  Future<String> establishSession({
    required E2eePublicKeyBundle peerBundle,
    required E2eeSessionStore sessionStore,
  });

  /// Encrypts locally and durably commits advanced session state before
  /// returning ciphertext to the caller.
  Future<E2eeCiphertextEnvelope> encrypt({
    required String sessionId,
    required Uint8List plaintext,
    required E2eeSessionStore sessionStore,
  });

  /// Authenticates/decrypts locally and atomically commits ratchet state plus
  /// the envelope replay marker before returning plaintext.
  Future<Uint8List> decrypt({
    required String sessionId,
    required E2eeCiphertextEnvelope envelope,
    required E2eeSessionStore sessionStore,
  });

  Future<String> identityFingerprint({
    required String accountId,
    required String deviceId,
  });
}

void _requireIdentifier(String value, String name) {
  if (value.isEmpty ||
      value.length > 128 ||
      !RegExp(r'^[A-Za-z0-9_-]+$').hasMatch(value)) {
    throw ArgumentError.value(value, name, 'Must be a safe 1–128 character identifier');
  }
}
