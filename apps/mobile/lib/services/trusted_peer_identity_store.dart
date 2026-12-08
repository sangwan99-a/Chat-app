import 'dart:convert';

import 'package:crypto/crypto.dart';

import 'e2ee_private_material_vault.dart';

/// Result of comparing a server-provided public identity key with local history.
enum PeerIdentityStatus {
  firstSeenUnverified,
  unchangedUnverified,
  verified,
  keyChanged,
}

class PeerRosterObservation {
  const PeerRosterObservation({required this.changed, required this.rollbackDetected, required this.highestVersion});
  final bool changed;
  final bool rollbackDetected;
  final int highestVersion;
}

/// A local observation. A changed key never replaces the previously observed
/// key until the user explicitly verifies the new fingerprint out of band.
class PeerIdentityObservation {
  const PeerIdentityObservation({
    required this.status,
    required this.fingerprint,
    this.previousFingerprint,
  });

  final PeerIdentityStatus status;
  final String fingerprint;
  final String? previousFingerprint;

  bool get mayEncrypt => status == PeerIdentityStatus.verified;
}

/// Stores public peer identity history in platform secure storage.
///
/// This is a safety-state primitive, not a cryptographic protocol. It computes
/// the fingerprint locally and does not trust the server's fingerprint field.
/// The caller must display the fingerprint and only call [confirmVerified]
/// after the user has compared it with the peer through an independent channel.
class TrustedPeerIdentityStore {
  TrustedPeerIdentityStore({SecretStorage? storage})
      : _storage = storage ?? FlutterSecretStorage();

  final SecretStorage _storage;
  static const _prefix = 'chat.peer-identity.v1';
  static const _rosterPrefix = 'chat.peer-roster.v1';

  /// Records a server roster revision without treating it as cryptographic proof.
  /// A lower revision than previously seen is surfaced as a possible rollback.
  Future<PeerRosterObservation> observeRosterVersion({
    required String accountId,
    required String peerUserId,
    required int version,
  }) async {
    _validateScope(accountId, 'accountId');
    _validateScope(peerUserId, 'peerUserId');
    if (version < 0) throw ArgumentError.value(version, 'version');
    final key = _rosterStorageKey(accountId, peerUserId);
    final raw = await _storage.read(key);
    if (raw == null) {
      await _storage.write(key, jsonEncode({
        'version': 1, 'highest': version, 'acknowledged': version,
        'rollbackObserved': false,
      }));
      return PeerRosterObservation(changed: false, rollbackDetected: false, highestVersion: version);
    }
    final record = _decodeRosterRecord(raw);
    final highest = record['highest'] as int;
    final acknowledged = record['acknowledged'] as int;
    final nextHighest = version > highest ? version : highest;
    // Persist a rollback warning across subsequent reads. A single lower
    // response must not make the warning disappear on the next normal read.
    // Clear it only after the server again reaches the highest revision seen.
    final rollbackObserved = version < highest
        ? true
        : version >= highest
            ? false
            : record['rollbackObserved'] == true;
    if (nextHighest != highest ||
        rollbackObserved != (record['rollbackObserved'] == true)) {
      await _storage.write(key, jsonEncode({
        'version': 1,
        'highest': nextHighest,
        'acknowledged': acknowledged,
        'rollbackObserved': rollbackObserved,
      }));
    }
    return PeerRosterObservation(
      changed: nextHighest > acknowledged,
      rollbackDetected: rollbackObserved,
      highestVersion: nextHighest,
    );
  }

  /// Acknowledges the latest roster only after the user has reviewed its device list.
  Future<void> acknowledgeRosterVersion({
    required String accountId,
    required String peerUserId,
    required int expectedVersion,
  }) async {
    _validateScope(accountId, 'accountId');
    _validateScope(peerUserId, 'peerUserId');
    final key = _rosterStorageKey(accountId, peerUserId);
    final raw = await _storage.read(key);
    if (raw == null) throw StateError('No peer device roster has been observed.');
    final record = _decodeRosterRecord(raw);
    final highest = record['highest'] as int;
    if (record['rollbackObserved'] == true) {
      throw StateError('Cannot acknowledge a peer roster while a rollback warning is active.');
    }
    if (highest != expectedVersion) {
      throw StateError('Peer device roster changed; refresh and review the latest list.');
    }
    await _storage.write(key, jsonEncode({
      'version': 1, 'highest': highest, 'acknowledged': highest,
      'rollbackObserved': record['rollbackObserved'] == true,
    }));
  }

  /// SHA-256 over the exact base64 text received for the public identity key.
  /// This matches the server's documented fingerprint input representation,
  /// but is independently computed on this device.
  String fingerprintFor(String identityKeyBase64) {
    if (identityKeyBase64.isEmpty || identityKeyBase64.length > 8192) {
      throw ArgumentError.value(identityKeyBase64, 'identityKeyBase64');
    }
    final decoded = base64Decode(identityKeyBase64);
    if (decoded.isEmpty || base64Encode(decoded) != identityKeyBase64) {
      throw ArgumentError.value(
        identityKeyBase64,
        'identityKeyBase64',
        'Identity key must be non-empty canonical base64',
      );
    }
    return 'sha256:${sha256.convert(utf8.encode(identityKeyBase64))}';
  }

  Future<PeerIdentityObservation> observe({
    required String accountId,
    required String peerUserId,
    required String peerDeviceId,
    required String identityKeyBase64,
  }) async {
    _validateScope(accountId, 'accountId');
    _validateScope(peerUserId, 'peerUserId');
    _validateScope(peerDeviceId, 'peerDeviceId');
    final fingerprint = fingerprintFor(identityKeyBase64);
    final key = _storageKey(accountId, peerUserId, peerDeviceId);
    final raw = await _storage.read(key);

    if (raw == null) {
      await _write(key, fingerprint: fingerprint, verified: false);
      return PeerIdentityObservation(
        status: PeerIdentityStatus.firstSeenUnverified,
        fingerprint: fingerprint,
      );
    }

    final record = _decodeRecord(raw);
    final current = record['fingerprint'] as String;
    final pending = record['pendingFingerprint'] as String?;
    final verified = record['verified'] as bool;

    if (pending != null) {
      if (fingerprint == pending) {
        return PeerIdentityObservation(
          status: PeerIdentityStatus.keyChanged,
          fingerprint: fingerprint,
          previousFingerprint: current,
        );
      }
      if (fingerprint == current) {
        return PeerIdentityObservation(
          status: PeerIdentityStatus.keyChanged,
          fingerprint: fingerprint,
          previousFingerprint: current,
        );
      }
    }

    if (fingerprint == current) {
      return PeerIdentityObservation(
        status: verified
            ? PeerIdentityStatus.verified
            : PeerIdentityStatus.unchangedUnverified,
        fingerprint: fingerprint,
      );
    }

    await _write(
      key,
      fingerprint: current,
      pendingFingerprint: fingerprint,
      verified: verified,
    );
    return PeerIdentityObservation(
      status: PeerIdentityStatus.keyChanged,
      fingerprint: fingerprint,
      previousFingerprint: current,
    );
  }

  /// Explicitly accepts a fingerprint only after independent user verification.
  ///
  /// [expectedFingerprint] prevents a stale UI confirmation from accepting a
  /// newer key that arrived after the user opened the verification screen.
  Future<void> confirmVerified({
    required String accountId,
    required String peerUserId,
    required String peerDeviceId,
    required String expectedFingerprint,
  }) async {
    _validateScope(accountId, 'accountId');
    _validateScope(peerUserId, 'peerUserId');
    _validateScope(peerDeviceId, 'peerDeviceId');
    if (!RegExp(r'^sha256:[a-f0-9]{64}$').hasMatch(expectedFingerprint)) {
      throw ArgumentError.value(expectedFingerprint, 'expectedFingerprint');
    }

    final key = _storageKey(accountId, peerUserId, peerDeviceId);
    final raw = await _storage.read(key);
    if (raw == null) throw StateError('No peer identity has been observed.');

    final record = _decodeRecord(raw);
    final current = record['fingerprint'] as String;
    final pending = record['pendingFingerprint'] as String?;
    // Once a replacement is pending, only that currently observed key can
    // be confirmed. A stale screen must not re-accept the previous key.
    final allowedFingerprint = pending ?? current;
    if (expectedFingerprint != allowedFingerprint) {
      throw StateError('Peer identity changed; refresh and verify the current fingerprint.');
    }

    await _write(
      key,
      fingerprint: expectedFingerprint,
      verified: true,
    );
  }

  Future<void> forgetPeer({
    required String accountId,
    required String peerUserId,
    required String peerDeviceId,
  }) async {
    _validateScope(accountId, 'accountId');
    _validateScope(peerUserId, 'peerUserId');
    _validateScope(peerDeviceId, 'peerDeviceId');
    await _storage.delete(_storageKey(accountId, peerUserId, peerDeviceId));
  }

  Future<void> _write(
    String key, {
    required String fingerprint,
    String? pendingFingerprint,
    required bool verified,
  }) =>
      _storage.write(
        key,
        jsonEncode({
          'version': 1,
          'fingerprint': fingerprint,
          'pendingFingerprint': pendingFingerprint,
          'verified': verified,
        }),
      );

  Map<String, dynamic> _decodeRosterRecord(String raw) {
    try {
      final value = jsonDecode(raw);
      if (value is! Map<String, dynamic> || value['version'] != 1 ||
          value['highest'] is! int || value['highest'] < 0 ||
          value['acknowledged'] is! int || value['acknowledged'] < 0 ||
          value['acknowledged'] > value['highest'] ||
          (value.containsKey('rollbackObserved') &&
              value['rollbackObserved'] is! bool)) throw const FormatException();
      return value;
    } on FormatException {
      throw const FormatException('Stored peer roster record is corrupted.');
    }
  }

  Map<String, dynamic> _decodeRecord(String raw) {
    try {
      final value = jsonDecode(raw);
      if (value is! Map<String, dynamic> ||
          value['version'] != 1 ||
          value['fingerprint'] is! String ||
          !RegExp(r'^sha256:[a-f0-9]{64}$')
              .hasMatch(value['fingerprint'] as String) ||
          value['verified'] is! bool ||
          (value['pendingFingerprint'] != null &&
              (value['pendingFingerprint'] is! String ||
                  !RegExp(r'^sha256:[a-f0-9]{64}$').hasMatch(
                    value['pendingFingerprint'] as String,
                  )))) {
        throw const FormatException();
      }
      return value;
    } on FormatException {
      throw const FormatException('Stored peer identity record is corrupted.');
    }
  }

  String _rosterStorageKey(String accountId, String peerUserId) {
    final scope = [accountId, peerUserId]
        .map((part) => base64Url.encode(utf8.encode(part)).replaceAll('=', ''))
        .join('.');
    return '$_rosterPrefix.$scope';
  }

  String _storageKey(String accountId, String peerUserId, String peerDeviceId) {
    final scope = [accountId, peerUserId, peerDeviceId]
        .map((part) => base64Url.encode(utf8.encode(part)).replaceAll('=', ''))
        .join('.');
    return '$_prefix.$scope';
  }

  void _validateScope(String value, String name) {
    if (value.isEmpty ||
        value.length > 128 ||
        !RegExp(r'^[A-Za-z0-9_-]+$').hasMatch(value)) {
      throw ArgumentError.value(value, name, 'Must be a safe 1–128 character identifier');
    }
  }
}
