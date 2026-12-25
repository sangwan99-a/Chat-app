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

  test('database key is generated once and restored from secure storage', () async {
    final storage = MemorySecretStorage();
    final vault = E2eePrivateMaterialVault(storage: storage);
    final first = await vault.readOrCreateDatabaseKey(
      accountId: 'account',
      deviceId: 'device',
    );
    final second = await vault.readOrCreateDatabaseKey(
      accountId: 'account',
      deviceId: 'device',
    );
    expect(first, hasLength(32));
    expect(second, orderedEquals(first));
    expect(
      storage.values.keys.where((key) => key.contains('databaseEncryptionKey')),
      hasLength(1),
    );
  });


  test('database key results are defensive copies', () async {
    final vault = E2eePrivateMaterialVault(storage: MemorySecretStorage());
    final first = await vault.readOrCreateDatabaseKey(
      accountId: 'account',
      deviceId: 'device',
    );
    final original = Uint8List.fromList(first);
    first.fillRange(0, first.length, 0);
    final restored = await vault.readOrCreateDatabaseKey(
      accountId: 'account',
      deviceId: 'device',
    );
    expect(restored, orderedEquals(original));
  });

  test('vault accepts exactly 1 MiB and rejects larger private material', () async {
    final storage = MemorySecretStorage();
    final vault = E2eePrivateMaterialVault(storage: storage);
    await vault.write(
      accountId: 'account',
      deviceId: 'device',
      kind: PrivateMaterialKind.ratchetSessionState,
      recordId: 'max',
      bytes: Uint8List(maxPrivateMaterialBytes),
    );
    await expectLater(
      vault.write(
        accountId: 'account',
        deviceId: 'device',
        kind: PrivateMaterialKind.ratchetSessionState,
        recordId: 'over',
        bytes: Uint8List(maxPrivateMaterialBytes + 1),
      ),
      throwsArgumentError,
    );
  });

  test('database key creation coalesces concurrent calls', () async {
    final storage = MemorySecretStorage();
    final vault = E2eePrivateMaterialVault(storage: storage);
    final results = await Future.wait(List.generate(
      8,
      (_) => vault.readOrCreateDatabaseKey(
        accountId: 'account',
        deviceId: 'device',
      ),
    ));
    for (final result in results.skip(1)) {
      expect(result, orderedEquals(results.first));
    }
  });


  test('database key cache is cleared after explicit account deletion', () async {
    final storage = MemorySecretStorage();
    final vault = E2eePrivateMaterialVault(storage: storage);
    final first = await vault.readOrCreateDatabaseKey(
      accountId: 'account',
      deviceId: 'device',
    );
    await vault.deleteAccount(accountId: 'account');
    final second = await vault.readOrCreateDatabaseKey(
      accountId: 'account',
      deviceId: 'device',
    );
    expect(second, hasLength(32));
    expect(second, isNot(orderedEquals(first)));
  });

  test('database key restore rejects corrupted key length', () async {
    final storage = MemorySecretStorage();
    storage.values[
      'chat.e2ee.v1.account.device.databaseEncryptionKey.session-database'
    ] = 'AQID';
    final vault = E2eePrivateMaterialVault(storage: storage);
    await expectLater(
      vault.readOrCreateDatabaseKey(accountId: 'account', deviceId: 'device'),
      throwsFormatException,
    );
  });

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
