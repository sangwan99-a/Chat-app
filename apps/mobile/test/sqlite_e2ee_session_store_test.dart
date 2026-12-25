import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:chat/services/e2ee_protocol.dart';
import 'package:chat/services/sqlite_e2ee_session_store.dart';
import 'package:chat/services/e2ee_private_material_vault.dart';
import 'package:flutter_test/flutter_test.dart';


class _TestSecretStorage implements SecretStorage {
  final values = <String, String>{};
  @override
  Future<String?> read(String key) async => values[key];
  @override
  Future<void> write(String key, String value) async { values[key] = value; }
  @override
  Future<void> delete(String key) async { values.remove(key); }
  @override
  Future<Map<String, String>> readAll() async => Map.of(values);
}

void main() {
  late Directory directory;
  final key = Uint8List.fromList(List<int>.generate(32, (i) => i + 1));

  setUp(() async {
    directory = await Directory.systemTemp.createTemp('chat-e2ee-sqlite-');
  });

  tearDown(() async {
    if (await directory.exists()) {
      await directory.delete(recursive: true);
    }
  });

  String databasePath() => '${directory.path}/sessions.db';

  test('encrypted database persists state and replay marker across reopen',
      () async {
    final store = SqliteE2eeSessionStore.open(path: databasePath(), databaseKey: key);
    final result = await store.commit(
      sessionId: 'session-1',
      expectedRevision: 0,
      nextOpaqueState: Uint8List.fromList([11, 12, 13]),
      processedEnvelopeId: 'envelope-1',
    );
    expect(result, E2eeCommitResult.committed);
    await store.close();

    final bytes = await File(databasePath()).readAsBytes();
    expect(
      utf8.decode(bytes.take(15).toList(), allowMalformed: true),
      isNot('SQLite format 3'),
      reason: 'The database file must not have a plaintext SQLite header.',
    );

    final reopened =
        SqliteE2eeSessionStore.open(path: databasePath(), databaseKey: key);
    final snapshot = await reopened.read('session-1');
    expect(snapshot?.revision, 1);
    expect(snapshot?.opaqueState, orderedEquals([11, 12, 13]));
    expect(
      await reopened.hasProcessedEnvelope(
        sessionId: 'session-1',
        envelopeId: 'envelope-1',
      ),
      isTrue,
    );
    await reopened.close();
  });


  test('vault-backed open persists the database key across store instances',
      () async {
    final vault = E2eePrivateMaterialVault(storage: _TestSecretStorage());
    final first = await SqliteE2eeSessionStore.openWithVault(
      path: databasePath(),
      vault: vault,
      accountId: 'account',
      deviceId: 'device',
    );
    await first.commit(
      sessionId: 'mls-group-1',
      expectedRevision: 0,
      nextOpaqueState: Uint8List.fromList([4, 5, 6]),
      processedEnvelopeId: 'message-1',
    );
    await first.close();

    final second = await SqliteE2eeSessionStore.openWithVault(
      path: databasePath(),
      vault: vault,
      accountId: 'account',
      deviceId: 'device',
    );
    expect((await second.read('mls-group-1'))?.opaqueState, [4, 5, 6]);
    await second.close();
  });

  test('rejects oversized opaque MLS snapshots before opening a transaction',
      () async {
    final store = SqliteE2eeSessionStore.open(
      path: databasePath(),
      databaseKey: key,
    );
    await expectLater(
      store.commit(
        sessionId: 'session-1',
        expectedRevision: 0,
        nextOpaqueState: Uint8List(maxEncryptedMlsStateBytes + 1),
        processedEnvelopeId: 'envelope-1',
      ),
      throwsArgumentError,
    );
    expect(await store.read('session-1'), isNull);
    await store.close();
  });

  test('wrong key fails closed when opening an existing database', () async {
    final store = SqliteE2eeSessionStore.open(path: databasePath(), databaseKey: key);
    await store.commit(
      sessionId: 'session-1',
      expectedRevision: 0,
      nextOpaqueState: Uint8List.fromList([1]),
      processedEnvelopeId: 'envelope-1',
    );
    await store.close();

    final wrongKey = Uint8List.fromList(List<int>.filled(32, 0xA5));
    expect(
      () => SqliteE2eeSessionStore.open(path: databasePath(), databaseKey: wrongKey),
      throwsA(anything),
    );
  });

  test('rejects an invalid database key length', () {
    expect(
      () => SqliteE2eeSessionStore.open(
        path: databasePath(),
        databaseKey: Uint8List.fromList([1, 2, 3]),
      ),
      throwsArgumentError,
    );
    expect(File(databasePath()).existsSync(), isFalse);
  });

  test('stale revisions and duplicate envelopes do not advance state',
      () async {
    final store = SqliteE2eeSessionStore.open(path: databasePath(), databaseKey: key);
    expect(
      await store.commit(
        sessionId: 'session-1',
        expectedRevision: 0,
        nextOpaqueState: Uint8List.fromList([1]),
        processedEnvelopeId: 'envelope-1',
      ),
      E2eeCommitResult.committed,
    );
    expect(
      await store.commit(
        sessionId: 'session-1',
        expectedRevision: 0,
        nextOpaqueState: Uint8List.fromList([2]),
        processedEnvelopeId: 'envelope-2',
      ),
      E2eeCommitResult.revisionConflict,
    );
    expect(
      await store.commit(
        sessionId: 'session-1',
        expectedRevision: 1,
        nextOpaqueState: Uint8List.fromList([3]),
        processedEnvelopeId: 'envelope-1',
      ),
      E2eeCommitResult.alreadyProcessed,
    );
    final snapshot = await store.read('session-1');
    expect(snapshot?.revision, 1);
    expect(snapshot?.opaqueState, [1]);
    expect(
      await store.hasProcessedEnvelope(
        sessionId: 'session-1',
        envelopeId: 'envelope-2',
      ),
      isFalse,
    );
    await store.close();
  });

  test('independent database connections serialize competing commits',
      () async {
    final first = SqliteE2eeSessionStore.open(path: databasePath(), databaseKey: key);
    final second = SqliteE2eeSessionStore.open(path: databasePath(), databaseKey: key);

    final results = await Future.wait([
      first.commit(
        sessionId: 'session-1',
        expectedRevision: 0,
        nextOpaqueState: Uint8List.fromList([1]),
        processedEnvelopeId: 'envelope-a',
      ),
      second.commit(
        sessionId: 'session-1',
        expectedRevision: 0,
        nextOpaqueState: Uint8List.fromList([2]),
        processedEnvelopeId: 'envelope-b',
      ),
    ]);

    expect(results.where((r) => r == E2eeCommitResult.committed), hasLength(1));
    expect(
      results.where((r) => r == E2eeCommitResult.revisionConflict),
      hasLength(1),
    );
    final snapshot = await first.read('session-1');
    expect(snapshot?.revision, 1);

    await first.close();
    await second.close();
  });

  test('deletion removes state and replay markers together', () async {
    final store = SqliteE2eeSessionStore.open(path: databasePath(), databaseKey: key);
    await store.commit(
      sessionId: 'session-1',
      expectedRevision: 0,
      nextOpaqueState: Uint8List.fromList([1]),
      processedEnvelopeId: 'envelope-1',
    );

    await store.delete('session-1');

    expect(await store.read('session-1'), isNull);
    expect(
      await store.hasProcessedEnvelope(
        sessionId: 'session-1',
        envelopeId: 'envelope-1',
      ),
      isFalse,
    );
    await store.close();
  });
}
