import 'dart:convert';
import 'dart:math';
import 'dart:typed_data';

import 'package:flutter_secure_storage/flutter_secure_storage.dart';

const int maxPrivateMaterialBytes = 1024 * 1024;
const int _maxPrivateMaterialBase64Characters =
    ((maxPrivateMaterialBytes + 2) ~/ 3) * 4;

/// The only storage operations the E2EE vault needs. Kept injectable so
/// lifecycle and isolation behavior can be tested without real key material.
abstract interface class SecretStorage {
  Future<String?> read(String key);
  Future<void> write(String key, String value);
  Future<void> delete(String key);
  Future<Map<String, String>> readAll();
}

class FlutterSecretStorage implements SecretStorage {
  FlutterSecretStorage({FlutterSecureStorage? storage})
      : _storage = storage ?? const FlutterSecureStorage();

  final FlutterSecureStorage _storage;

  @override
  Future<String?> read(String key) => _storage.read(key: key);

  @override
  Future<void> write(String key, String value) =>
      _storage.write(key: key, value: value);

  @override
  Future<void> delete(String key) => _storage.delete(key: key);

  @override
  Future<Map<String, String>> readAll() => _storage.readAll();
}

/// Secret categories are deliberately explicit: public keys must not be
/// placed in this vault, and this class performs no cryptographic operation.
enum PrivateMaterialKind {
  identityPrivateKey,
  signedPreKeyPrivate,
  oneTimePreKeyPrivate,
  ratchetSessionState,
  databaseEncryptionKey,
}

/// Platform-backed local storage boundary for opaque private material.
///
/// The caller must supply bytes produced by the selected, reviewed crypto
/// implementation. This class does not generate, derive, encrypt, or export
/// keys to the API. The application must still handle platform backup,
/// device migration, lock-screen and web-origin security policies.
class E2eePrivateMaterialVault {
  E2eePrivateMaterialVault({SecretStorage? storage})
      : _storage = storage ?? FlutterSecretStorage();

  final SecretStorage _storage;
  final Map<String, Future<Uint8List>> _databaseKeyLoads = {};
  static const _prefix = 'chat.e2ee.v1';


  /// Loads or creates the 256-bit key for this device's encrypted MLS database.
  ///
  /// The key is generated locally with the platform CSPRNG and stored only in
  /// the platform secure-storage provider (Android Keystore, Apple Keychain,
  /// WebCrypto-backed storage, Windows DPAPI, or the platform provider used by
  /// flutter_secure_storage). There is no plaintext or hard-coded fallback.
  ///
  /// Keep one vault instance per account/device in the app process so
  /// concurrent callers share the same in-flight creation operation.
  Future<Uint8List> readOrCreateDatabaseKey({
    required String accountId,
    required String deviceId,
  }) {
    _validateScope(accountId, 'accountId');
    _validateScope(deviceId, 'deviceId');
    final scope = '$accountId.$deviceId';
    final pending = _databaseKeyLoads[scope];
    if (pending != null) {
      return pending.then((key) => Uint8List.fromList(key));
    }

    final creation = _loadOrCreateDatabaseKey(accountId, deviceId);
    _databaseKeyLoads[scope] = creation;
    return creation.whenComplete(() {
      if (identical(_databaseKeyLoads[scope], creation)) {
        _databaseKeyLoads.remove(scope);
      }
    }).then((key) => Uint8List.fromList(key));
  }

  Future<Uint8List> _loadOrCreateDatabaseKey(
    String accountId,
    String deviceId,
  ) async {
    const recordId = 'session-database';
    final existing = await read(
      accountId: accountId,
      deviceId: deviceId,
      kind: PrivateMaterialKind.databaseEncryptionKey,
      recordId: recordId,
    );
    if (existing != null) {
      if (existing.length != 32) {
        throw const FormatException(
          'Stored E2EE database key must be exactly 32 bytes.',
        );
      }
      return existing;
    }

    final key = Uint8List.fromList(
      List<int>.generate(32, (_) => Random.secure().nextInt(256)),
    );
    await write(
      accountId: accountId,
      deviceId: deviceId,
      kind: PrivateMaterialKind.databaseEncryptionKey,
      recordId: recordId,
      bytes: key,
    );
    final restored = await read(
      accountId: accountId,
      deviceId: deviceId,
      kind: PrivateMaterialKind.databaseEncryptionKey,
      recordId: recordId,
    );
    if (restored == null || restored.length != 32) {
      throw StateError('E2EE database key could not be persisted securely.');
    }
    key.fillRange(0, key.length, 0);
    return restored;
  }

  Future<void> write({
    required String accountId,
    required String deviceId,
    required PrivateMaterialKind kind,
    required String recordId,
    required Uint8List bytes,
  }) async {
    _validateScope(accountId, 'accountId');
    _validateScope(deviceId, 'deviceId');
    _validateScope(recordId, 'recordId');
    if (bytes.isEmpty || bytes.length > maxPrivateMaterialBytes) {
      throw ArgumentError.value(
        bytes.length,
        'bytes',
        'Private material must contain 1 byte to 1 MiB.',
      );
    }
    final key = _storageKey(accountId, deviceId, kind, recordId);
    await _storage.write(key, base64Encode(bytes));
  }

  Future<Uint8List?> read({
    required String accountId,
    required String deviceId,
    required PrivateMaterialKind kind,
    required String recordId,
  }) async {
    _validateScope(accountId, 'accountId');
    _validateScope(deviceId, 'deviceId');
    _validateScope(recordId, 'recordId');
    final encoded = await _storage.read(
      _storageKey(accountId, deviceId, kind, recordId),
    );
    if (encoded == null) return null;
    if (encoded.isEmpty ||
        encoded.length > _maxPrivateMaterialBase64Characters) {
      throw const FormatException('Stored private material is empty or oversized.');
    }
    try {
      final decoded = base64Decode(encoded);
      if (decoded.isEmpty ||
          decoded.length > maxPrivateMaterialBytes ||
          base64Encode(decoded) != encoded) {
        throw const FormatException('Stored private material is not canonical.');
      }
      return Uint8List.fromList(decoded);
    } on FormatException {
      throw const FormatException('Stored private material is corrupted.');
    }
  }

  Future<void> delete({
    required String accountId,
    required String deviceId,
    required PrivateMaterialKind kind,
    required String recordId,
  }) async {
    _validateScope(accountId, 'accountId');
    _validateScope(deviceId, 'deviceId');
    _validateScope(recordId, 'recordId');
    if (kind == PrivateMaterialKind.databaseEncryptionKey &&
        recordId == 'session-database') {
      final scope = '$accountId.$deviceId';
      final pending = _databaseKeyLoads[scope];
      if (pending != null) {
        try { await pending; } catch (_) { /* Continue explicit deletion. */ }
      }
      _databaseKeyLoads.remove(scope);
    }
    await _storage.delete(
      _storageKey(accountId, deviceId, kind, recordId),
    );
  }

  /// Deletes all private material belonging to one device on this account.
  /// This is intended for an explicit device-removal flow, not ordinary sign-out.
  Future<void> deleteDevice({
    required String accountId,
    required String deviceId,
  }) async {
    _validateScope(accountId, 'accountId');
    _validateScope(deviceId, 'deviceId');
    final scope = '$accountId.$deviceId';
    final pending = _databaseKeyLoads[scope];
    if (pending != null) {
      try { await pending; } catch (_) { /* Continue explicit deletion. */ }
    }
    final prefix = '$_prefix.$accountId.$deviceId.';
    final keys = (await _storage.readAll()).keys
        .where((key) => key.startsWith(prefix))
        .toList(growable: false);
    for (final key in keys) {
      await _storage.delete(key);
    }
    _databaseKeyLoads.remove('$accountId.$deviceId');
  }

  /// Deletes all private material for an account on this installation.
  /// This is destructive and should only follow explicit account removal.
  Future<void> deleteAccount({required String accountId}) async {
    _validateScope(accountId, 'accountId');
    final pending = _databaseKeyLoads.entries
        .where((entry) => entry.key.startsWith('$accountId.'))
        .map((entry) => entry.value);
    for (final future in pending) {
      try { await future; } catch (_) { /* Continue explicit deletion. */ }
    }
    final prefix = '$_prefix.$accountId.';
    final keys = (await _storage.readAll()).keys
        .where((key) => key.startsWith(prefix))
        .toList(growable: false);
    for (final key in keys) {
      await _storage.delete(key);
    }
    _databaseKeyLoads.removeWhere((scope, _) => scope.startsWith('$accountId.'));
  }

  String _storageKey(
    String accountId,
    String deviceId,
    PrivateMaterialKind kind,
    String recordId,
  ) => '$_prefix.$accountId.$deviceId.${kind.name}.$recordId';

  void _validateScope(String value, String name) {
    if (value.isEmpty ||
        value.length > 128 ||
        !RegExp(r'^[A-Za-z0-9_-]+$').hasMatch(value)) {
      throw ArgumentError.value(
        value,
        name,
        'Must be a safe 1–128 character identifier',
      );
    }
  }
}
