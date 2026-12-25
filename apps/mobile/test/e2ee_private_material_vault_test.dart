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

  @override
  Future<Map<String, String>> readAll() async => Map.of(values);

  test('accepts exactly 1 MiB and rejects private material above the limit', () async {
    final storage = MemorySecretStorage();
    final vault = E2eePrivateMaterialVault(storage: storage);
    final maximum = Uint8List(maxPrivateMaterialBytes);
    await vault.write(
      accountId: 'account',
      deviceId: 'device',
      kind: PrivateMaterialKind.ratchetSessionState,
      recordId: 'maximum',
      bytes: maximum,
    );
    expect(
      await vault.read(
        accountId: 'account',
        deviceId: 'device',
        kind: PrivateMaterialKind.ratchetSessionState,
        recordId: 'maximum',
      ),
      hasLength(maxPrivateMaterialBytes),
    );
    await expectLater(
      vault.write(
        accountId: 'account',
        deviceId: 'device',
        kind: PrivateMaterialKind.ratchetSessionState,
        recordId: 'oversized',
        bytes: Uint8List(maxPrivateMaterialBytes + 1),
      ),
      throwsArgumentError,
    );
    expect(storage.values.keys, hasLength(1));
  });

  test('rejects non-canonical stored Base64 padding bits', () async {
    final storage = MemorySecretStorage();
    final vault = E2eePrivateMaterialVault(storage: storage);
    storage.values['chat.e2ee.v1.account.device.identityPrivateKey.record'] = 'AB==';
    await expectLater(
      vault.read(
        accountId: 'account',
        deviceId: 'device',
        kind: PrivateMaterialKind.identityPrivateKey,
        recordId: 'record',
      ),
      throwsFormatException,
    );
  });

  test('rejects oversized encoded records before decoding them', () async {
    final storage = MemorySecretStorage();
    final vault = E2eePrivateMaterialVault(storage: storage);
    storage.values['chat.e2ee.v1.account.device.identityPrivateKey.record'] =
        List<String>.filled(1400000, 'A').join();
    await expectLater(
      vault.read(
        accountId: 'account',
        deviceId: 'device',
        kind: PrivateMaterialKind.identityPrivateKey,
        recordId: 'record',
      ),
      throwsFormatException,
    );
  });

  test('returns an independent copy of restored secret bytes', () async {
    final storage = MemorySecretStorage();
    final vault = E2eePrivateMaterialVault(storage: storage);
    await vault.write(
      accountId: 'account',
      deviceId: 'device',
      kind: PrivateMaterialKind.identityPrivateKey,
      recordId: 'identity',
      bytes: Uint8List.fromList([1, 2, 3]),
    );
    final restored = await vault.read(
      accountId: 'account',
      deviceId: 'device',
      kind: PrivateMaterialKind.identityPrivateKey,
      recordId: 'identity',
    );
    restored![0] = 99;
    expect(
      await vault.read(
        accountId: 'account',
        deviceId: 'device',
        kind: PrivateMaterialKind.identityPrivateKey,
        recordId: 'identity',
      ),
      [1, 2, 3],
    );
  });

  test('account cleanup does not delete another account with a shared prefix', () async {
    final storage = MemorySecretStorage();
    final vault = E2eePrivateMaterialVault(storage: storage);
    for (final account in ['account', 'account-archive']) {
      await vault.write(
        accountId: account,
        deviceId: 'device',
        kind: PrivateMaterialKind.identityPrivateKey,
        recordId: 'identity',
        bytes: Uint8List.fromList([1]),
      );
    }
    await vault.deleteAccount(accountId: 'account');
    expect(storage.values.keys, hasLength(1));
    expect(
      await vault.read(
        accountId: 'account-archive',
        deviceId: 'device',
        kind: PrivateMaterialKind.identityPrivateKey,
        recordId: 'identity',
      ),
      [1],
    );
  });

}

class FailingDeleteSecretStorage extends MemorySecretStorage {
  String? failOnDeleteKey;

  @override
  Future<void> delete(String key) async {
    if (key == failOnDeleteKey) {
      throw StateError('Simulated secure-storage deletion failure');
    }
    await super.delete(key);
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

  test('device cleanup deletes only that device private material', () async {
    final storage = MemorySecretStorage();
    final vault = E2eePrivateMaterialVault(storage: storage);
    final bytes = Uint8List.fromList([4, 5, 6]);

    Future<void> writeFor(String account, String device, String record) =>
        vault.write(
          accountId: account,
          deviceId: device,
          kind: PrivateMaterialKind.identityPrivateKey,
          recordId: record,
          bytes: bytes,
        );

    await writeFor('account-a', 'device-a', 'identity');
    await writeFor('account-a', 'device-b', 'identity');
    await writeFor('account-b', 'device-a', 'identity');

    await vault.deleteDevice(accountId: 'account-a', deviceId: 'device-a');

    expect(storage.values.keys, hasLength(2));
    expect(await vault.read(
      accountId: 'account-a',
      deviceId: 'device-b',
      kind: PrivateMaterialKind.identityPrivateKey,
      recordId: 'identity',
    ), orderedEquals(bytes));
    expect(await vault.read(
      accountId: 'account-b',
      deviceId: 'device-a',
      kind: PrivateMaterialKind.identityPrivateKey,
      recordId: 'identity',
    ), orderedEquals(bytes));
  });

  test('account cleanup deletes only that account private material', () async {
    final storage = MemorySecretStorage();
    final vault = E2eePrivateMaterialVault(storage: storage);
    final bytes = Uint8List.fromList([7, 8, 9]);

    await vault.write(
      accountId: 'account-a',
      deviceId: 'device-a',
      kind: PrivateMaterialKind.databaseEncryptionKey,
      recordId: 'database',
      bytes: bytes,
    );
    await vault.write(
      accountId: 'account-a',
      deviceId: 'device-b',
      kind: PrivateMaterialKind.ratchetSessionState,
      recordId: 'session',
      bytes: bytes,
    );
    await vault.write(
      accountId: 'account-b',
      deviceId: 'device-a',
      kind: PrivateMaterialKind.identityPrivateKey,
      recordId: 'identity',
      bytes: bytes,
    );

    await vault.deleteAccount(accountId: 'account-a');

    expect(storage.values.keys, hasLength(1));
    expect(await vault.read(
      accountId: 'account-b',
      deviceId: 'device-a',
      kind: PrivateMaterialKind.identityPrivateKey,
      recordId: 'identity',
    ), orderedEquals(bytes));
  });

  test('rejects empty or malformed stored private material', () async {
    final storage = MemorySecretStorage();
    final vault = E2eePrivateMaterialVault(storage: storage);
    storage.values['chat.e2ee.v1.account.device.identityPrivateKey.record'] = '';

    await expectLater(vault.read(
      accountId: 'account',
      deviceId: 'device',
      kind: PrivateMaterialKind.identityPrivateKey,
      recordId: 'record',
    ), throwsFormatException);

    storage.values['chat.e2ee.v1.account.device.identityPrivateKey.record'] = '%%%';
    await expectLater(vault.read(
      accountId: 'account',
      deviceId: 'device',
      kind: PrivateMaterialKind.identityPrivateKey,
      recordId: 'record',
    ), throwsFormatException);
  });


  test('cleanup failure is surfaced and can be retried', () async {
    final storage = FailingDeleteSecretStorage();
    final vault = E2eePrivateMaterialVault(storage: storage);
    final bytes = Uint8List.fromList([3, 2, 1]);

    for (final record in ['identity', 'signed-prekey', 'ratchet']) {
      await vault.write(
        accountId: 'account',
        deviceId: 'device',
        kind: PrivateMaterialKind.identityPrivateKey,
        recordId: record,
        bytes: bytes,
      );
    }

    storage.failOnDeleteKey =
        'chat.e2ee.v1.account.device.identityPrivateKey.signed-prekey';

    await expectLater(
      vault.deleteDevice(accountId: 'account', deviceId: 'device'),
      throwsStateError,
    );
    expect(storage.values, hasLength(2));

    storage.failOnDeleteKey = null;
    await vault.deleteDevice(accountId: 'account', deviceId: 'device');
    expect(storage.values, isEmpty);
  });

}
