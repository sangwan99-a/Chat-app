import 'dart:typed_data';

import 'package:chat/services/e2ee_protocol.dart';
import 'package:flutter_test/flutter_test.dart';

/// Test-only reference implementation. It is deliberately not wired into the
/// app and makes no claim about durable or crash-safe platform storage.
class _InMemorySessionStore implements E2eeSessionStore {
  final Map<String, E2eeSessionSnapshot> _sessions = {};
  final Map<String, Set<String>> _processed = {};

  @override
  Future<E2eeSessionSnapshot?> read(String sessionId) async {
    final value = _sessions[sessionId];
    if (value == null) return null;
    return E2eeSessionSnapshot(
      sessionId: value.sessionId,
      revision: value.revision,
      opaqueState: value.opaqueState,
    );
  }

  @override
  Future<E2eeCommitResult> commit({
    required String sessionId,
    required int expectedRevision,
    required Uint8List nextOpaqueState,
    required String processedEnvelopeId,
  }) async {
    if (nextOpaqueState.isEmpty) {
      throw ArgumentError.value(nextOpaqueState, 'nextOpaqueState');
    }
    final processed = _processed.putIfAbsent(sessionId, () => <String>{});
    if (processed.contains(processedEnvelopeId)) {
      return E2eeCommitResult.alreadyProcessed;
    }
    final current = _sessions[sessionId];
    final actualRevision = current?.revision ?? 0;
    if (actualRevision != expectedRevision) {
      return E2eeCommitResult.revisionConflict;
    }

    // Both mutations happen synchronously, modelling the contract's atomic
    // state + replay-marker boundary for tests only.
    _sessions[sessionId] = E2eeSessionSnapshot(
      sessionId: sessionId,
      revision: actualRevision + 1,
      opaqueState: nextOpaqueState,
    );
    processed.add(processedEnvelopeId);
    return E2eeCommitResult.committed;
  }

  @override
  Future<bool> hasProcessedEnvelope({
    required String sessionId,
    required String envelopeId,
  }) async =>
      _processed[sessionId]?.contains(envelopeId) ?? false;

  @override
  Future<void> delete(String sessionId) async {
    _sessions.remove(sessionId);
    _processed.remove(sessionId);
  }
}

void main() {
  late _InMemorySessionStore store;

  setUp(() {
    store = _InMemorySessionStore();
  });

  test('first commit creates revision one and records replay marker', () async {
    final result = await store.commit(
      sessionId: 'session-1',
      expectedRevision: 0,
      nextOpaqueState: Uint8List.fromList([1, 2]),
      processedEnvelopeId: 'envelope-1',
    );

    expect(result, E2eeCommitResult.committed);
    final snapshot = await store.read('session-1');
    expect(snapshot?.revision, 1);
    expect(snapshot?.opaqueState, orderedEquals([1, 2]));
    expect(
      await store.hasProcessedEnvelope(
        sessionId: 'session-1',
        envelopeId: 'envelope-1',
      ),
      isTrue,
    );
  });

  test('stale revision cannot change state or add replay marker', () async {
    await store.commit(
      sessionId: 'session-1',
      expectedRevision: 0,
      nextOpaqueState: Uint8List.fromList([1]),
      processedEnvelopeId: 'envelope-1',
    );

    final result = await store.commit(
      sessionId: 'session-1',
      expectedRevision: 0,
      nextOpaqueState: Uint8List.fromList([9]),
      processedEnvelopeId: 'envelope-2',
    );

    expect(result, E2eeCommitResult.revisionConflict);
    expect((await store.read('session-1'))?.opaqueState, [1]);
    expect(
      await store.hasProcessedEnvelope(
        sessionId: 'session-1',
        envelopeId: 'envelope-2',
      ),
      isFalse,
    );
  });

  test('duplicate envelope never advances session twice', () async {
    await store.commit(
      sessionId: 'session-1',
      expectedRevision: 0,
      nextOpaqueState: Uint8List.fromList([1]),
      processedEnvelopeId: 'envelope-1',
    );

    final result = await store.commit(
      sessionId: 'session-1',
      expectedRevision: 1,
      nextOpaqueState: Uint8List.fromList([2]),
      processedEnvelopeId: 'envelope-1',
    );

    expect(result, E2eeCommitResult.alreadyProcessed);
    expect((await store.read('session-1'))?.revision, 1);
    expect((await store.read('session-1'))?.opaqueState, [1]);
  });

  test('concurrent commits using the same revision allow only one winner',
      () async {
    final results = await Future.wait([
      store.commit(
        sessionId: 'session-1',
        expectedRevision: 0,
        nextOpaqueState: Uint8List.fromList([1]),
        processedEnvelopeId: 'envelope-a',
      ),
      store.commit(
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
    expect((await store.read('session-1'))?.revision, 1);
  });

  test('deleting a session also deletes its replay markers', () async {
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
  });

  test('invalid next state leaves state and replay markers unchanged', () async {
    await expectLater(
      store.commit(
        sessionId: 'session-1',
        expectedRevision: 0,
        nextOpaqueState: Uint8List(0),
        processedEnvelopeId: 'envelope-1',
      ),
      throwsArgumentError,
    );

    expect(await store.read('session-1'), isNull);
    expect(
      await store.hasProcessedEnvelope(
        sessionId: 'session-1',
        envelopeId: 'envelope-1',
      ),
      isFalse,
    );
  });
}
