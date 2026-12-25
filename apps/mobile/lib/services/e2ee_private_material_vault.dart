import 'dart:convert';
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
  static const _prefix = 'chat.e2ee.v1';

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
    final prefix = '$_prefix.$accountId.$deviceId.';
    final keys = (await _storage.readAll()).keys
        .where((key) => key.startsWith(prefix))
        .toList(growable: false);
    for (final key in keys) {
      await _storage.delete(key);
    }
  }

  /// Deletes all private material for an account on this installation.
  /// This is destructive and should only follow explicit account removal.
  Future<void> deleteAccount({required String accountId}) async {
    _validateScope(accountId, 'accountId');
    final prefix = '$_prefix.$accountId.';
    final keys = (await _storage.readAll()).keys
        .where((key) => key.startsWith(prefix))
        .toList(growable: false);
    for (final key in keys) {
      await _storage.delete(key);
    }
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
