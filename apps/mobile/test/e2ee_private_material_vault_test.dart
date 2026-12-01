import 'dart:typed_data';

import 'package:chat/services/e2ee_private_material_vault.dart';
import 'package:flutter_test/flutter_test.dart';

class MemorySecretStorage implements SecretStorage {
  final values = <String, String>{};

  @override
  Future<String?> read(String key) async => values[key];

  @override
  Future<void> write(String key, String value) async {
    values[key] = value;
  }

  @override
  Future<void> delete(String key) async {
    values.remove(key);
  }
}

void main() {
  test('private material round-trips without crossing account/device scopes', () async {
    final storage = MemorySecretStorage();
    final vault = E2eePrivateMaterialVault(storage: storage);
    final bytes = Uint8List.fromList([0, 1, 2, 127, 128, 255]);

    await vault.write(
      accountId: 'account-a',
      deviceId: 'device-a',
      kind: PrivateMaterialKind.identityPrivateKey,
      recordId: 'identity',
      bytes: bytes,
    );

    final restored = await vault.read(
      accountId: 'account-a',
      deviceId: 'device-a',
      kind: PrivateMaterialKind.identityPrivateKey,
      recordId: 'identity',
    );
    final otherDevice = await vault.read(
      accountId: 'account-a',
      deviceId: 'device-b',
      kind: PrivateMaterialKind.identityPrivateKey,
      recordId: 'identity',
    );
    final otherAccount = await vault.read(
      accountId: 'account-b',
      deviceId: 'device-a',
      kind: PrivateMaterialKind.identityPrivateKey,
      recordId: 'identity',
    );

    expect(restored, orderedEquals(bytes));
    expect(otherDevice, isNull);
    expect(otherAccount, isNull);
  });

  test('private material categories and record IDs are isolated', () async {
    final storage = MemorySecretStorage();
    final vault = E2eePrivateMaterialVault(storage: storage);
    final bytes = Uint8List.fromList([1, 2, 3]);

    await vault.write(
      accountId: 'account',
      deviceId: 'device',
      kind: PrivateMaterialKind.oneTimePreKeyPrivate,
      recordId: 'prekey-1',
      bytes: bytes,
    );

    expect(await vault.read(
      accountId: 'account',
      deviceId: 'device',
      kind: PrivateMaterialKind.signedPreKeyPrivate,
      recordId: 'prekey-1',
    ), isNull);
    expect(await vault.read(
      accountId: 'account',
      deviceId: 'device',
      kind: PrivateMaterialKind.oneTimePreKeyPrivate,
      recordId: 'prekey-2',
    ), isNull);
  });

  test('delete removes only the requested private material record', () async {
    final storage = MemorySecretStorage();
    final vault = E2eePrivateMaterialVault(storage: storage);
    final bytes = Uint8List.fromList([9, 8, 7]);

    await vault.write(
      accountId: 'account',
      deviceId: 'device',
      kind: PrivateMaterialKind.ratchetSessionState,
      recordId: 'session-a',
      bytes: bytes,
    );
    await vault.write(
      accountId: 'account',
      deviceId: 'device',
      kind: PrivateMaterialKind.ratchetSessionState,
      recordId: 'session-b',
      bytes: bytes,
    );

    await vault.delete(
      accountId: 'account',
      deviceId: 'device',
      kind: PrivateMaterialKind.ratchetSessionState,
      recordId: 'session-a',
    );

    expect(await vault.read(
      accountId: 'account',
      deviceId: 'device',
      kind: PrivateMaterialKind.ratchetSessionState,
      recordId: 'session-a',
    ), isNull);
    expect(await vault.read(
      accountId: 'account',
      deviceId: 'device',
      kind: PrivateMaterialKind.ratchetSessionState,
      recordId: 'session-b',
    ), orderedEquals(bytes));
  });

  test('rejects empty material and unsafe identifiers', () async {
    final vault = E2eePrivateMaterialVault(storage: MemorySecretStorage());

    await expectLater(vault.write(
      accountId: 'account',
      deviceId: 'device',
      kind: PrivateMaterialKind.identityPrivateKey,
      recordId: 'identity',
      bytes: Uint8List(0),
    ), throwsArgumentError);

    await expectLater(vault.read(
      accountId: 'account.with.dot',
      deviceId: 'device',
      kind: PrivateMaterialKind.identityPrivateKey,
      recordId: 'identity',
    ), throwsArgumentError);
  });
}
