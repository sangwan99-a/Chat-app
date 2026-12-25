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
  })  : _identityKey = Uint8List.fromList(identityKey),
        _signedPreKey = Uint8List.fromList(signedPreKey),
        _signedPreKeySignature = Uint8List.fromList(signedPreKeySignature),
        _oneTimePreKey =
            oneTimePreKey == null ? null : Uint8List.fromList(oneTimePreKey) {
    _requireIdentifier(accountId, 'accountId');
    _requireIdentifier(deviceId, 'deviceId');
    if (signedPreKeyId < 1 || signedPreKeyId > 2_147_483_647) {
      throw ArgumentError.value(
        signedPreKeyId,
        'signedPreKeyId',
        'Must be a positive 32-bit signed integer',
      );
    }
    if (_identityKey.isEmpty ||
        _signedPreKey.isEmpty ||
        _signedPreKeySignature.isEmpty) {
      throw ArgumentError('Public identity, signed prekey and signature are required.');
    }
    if ((this.oneTimePreKey == null) != (oneTimePreKeyId == null)) {
      throw ArgumentError('One-time prekey bytes and ID must be supplied together.');
    }
    if (oneTimePreKeyId != null &&
        (oneTimePreKeyId! < 1 || oneTimePreKeyId! > 2_147_483_647)) {
      throw ArgumentError.value(
        oneTimePreKeyId,
        'oneTimePreKeyId',
        'Must be a positive 32-bit signed integer',
      );
    }
    if (_oneTimePreKey != null && _oneTimePreKey.isEmpty) {
      throw ArgumentError('One-time prekey cannot be empty.');
    }
  }

  final String accountId;
  final String deviceId;
  final Uint8List _identityKey;
  final Uint8List _signedPreKey;
  final int signedPreKeyId;
  final Uint8List _signedPreKeySignature;
  final Uint8List? _oneTimePreKey;

  /// Return copies so callers cannot mutate validated public key material.
  Uint8List get identityKey => Uint8List.fromList(_identityKey);
  Uint8List get signedPreKey => Uint8List.fromList(_signedPreKey);
  Uint8List get signedPreKeySignature => Uint8List.fromList(_signedPreKeySignature);
  Uint8List? get oneTimePreKey =>
      _oneTimePreKey == null ? null : Uint8List.fromList(_oneTimePreKey);
  final int? oneTimePreKeyId;
}

/// Ciphertext envelope accepted by the transport layer. The transport must
/// never infer content type, decode plaintext or modify ciphertext bytes.
class E2eeCiphertextEnvelope {
  E2eeCiphertextEnvelope({
    required this.envelopeId,
    required this.protocolVersion,
    required Uint8List ciphertext,
  }) : _ciphertext = Uint8List.fromList(ciphertext) {
    _requireIdentifier(envelopeId, 'envelopeId');
    if (protocolVersion < 1) {
      throw ArgumentError.value(protocolVersion, 'protocolVersion');
    }
    if (_ciphertext.isEmpty) {
      throw ArgumentError('Ciphertext cannot be empty.');
    }
  }

  final String envelopeId;
  final int protocolVersion;
  final Uint8List _ciphertext;
  Uint8List get ciphertext => Uint8List.fromList(_ciphertext);
}

/// Opaque output of local attachment encryption. Private metadata and the
/// random content key must remain inside encryptedManifest/key envelopes.
/// This is a contract only; no production provider implements it yet.
class E2eeEncryptedAttachment {
  E2eeEncryptedAttachment({
    required Uint8List ciphertext,
    required Uint8List encryptedManifest,
    required Map<String, Uint8List> recipientKeyEnvelopes,
  }) : _ciphertext = Uint8List.fromList(ciphertext),
       _encryptedManifest = Uint8List.fromList(encryptedManifest),
       _recipientKeyEnvelopes = recipientKeyEnvelopes.map(
         (id, bytes) => MapEntry(id, Uint8List.fromList(bytes))) {
    if (_ciphertext.isEmpty || _encryptedManifest.isEmpty) {
      throw ArgumentError('Ciphertext and encrypted manifest are required.');
    }
    if (_recipientKeyEnvelopes.isEmpty || _recipientKeyEnvelopes.values.any((v) => v.isEmpty)) {
      throw ArgumentError('At least one non-empty recipient key envelope is required.');
    }
    for (final id in _recipientKeyEnvelopes.keys) { _requireIdentifier(id, 'recipient deviceId'); }
  }
  final Uint8List _ciphertext;
  final Uint8List _encryptedManifest;
  final Map<String, Uint8List> _recipientKeyEnvelopes;
  Uint8List get ciphertext => Uint8List.fromList(_ciphertext);
  Uint8List get encryptedManifest => Uint8List.fromList(_encryptedManifest);
  Map<String, Uint8List> get recipientKeyEnvelopes => _recipientKeyEnvelopes.map((id, v) => MapEntry(id, Uint8List.fromList(v)));
}

/// Result returned only after the crypto provider authenticates and decrypts
/// both the file and its private manifest.
class E2eeDecryptedAttachment {
  E2eeDecryptedAttachment({required Uint8List plaintext, required this.fileName, required this.mediaType})
      : _plaintext = Uint8List.fromList(plaintext) {
    if (_plaintext.isEmpty) throw ArgumentError('Decrypted attachment cannot be empty.');
    if (fileName.isEmpty || fileName.length > 255 || fileName.contains('/') || fileName.contains(String.fromCharCode(92))) {
      throw ArgumentError.value(fileName, 'fileName', 'Invalid display filename.');
    }
    if (mediaType.isEmpty || mediaType.length > 127) throw ArgumentError.value(mediaType, 'mediaType');
  }
  final Uint8List _plaintext;
  final String fileName;
  final String mediaType;
  Uint8List get plaintext => Uint8List.fromList(_plaintext);
}
/// A snapshot of opaque ratchet/session state. It must only be interpreted by
/// the crypto implementation that created it. State is capped at 16 MiB.
class E2eeSessionSnapshot {
  E2eeSessionSnapshot({
    required this.sessionId,
    required this.revision,
    required Uint8List opaqueState,
  }) : _opaqueState = Uint8List.fromList(opaqueState) {
    _requireIdentifier(sessionId, 'sessionId');
    if (revision < 0) throw ArgumentError.value(revision, 'revision');
    if (_opaqueState.isEmpty || _opaqueState.length > 16 * 1024 * 1024) {
      throw ArgumentError('Session state must contain 1 byte to 16 MiB.');
    }
  }

  final String sessionId;
  final int revision;
  final Uint8List _opaqueState;
  Uint8List get opaqueState => Uint8List.fromList(_opaqueState);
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

  /// Encrypt file bytes and private manifest locally; wrap the random content
  /// key for every intended recipient device. Must fail for untrusted/missing
  /// recipient sessions and authenticate the manifest against the ciphertext.
  Future<E2eeEncryptedAttachment> encryptAttachment({
    required Uint8List plaintext,
    required String fileName,
    required String mediaType,
    required List<String> recipientSessionIds,
    required E2eeSessionStore sessionStore,
  });

  /// Authenticate/decrypt the file and manifest. Reject tampering, unsupported
  /// versions and a key envelope not intended for this recipient session.
  Future<E2eeDecryptedAttachment> decryptAttachment({
    required Uint8List ciphertext,
    required Uint8List encryptedManifest,
    required Uint8List recipientKeyEnvelope,
    required String sessionId,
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
