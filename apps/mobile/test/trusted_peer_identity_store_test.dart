import 'dart:convert';

import 'package:chat/services/e2ee_private_material_vault.dart';
import 'package:chat/services/trusted_peer_identity_store.dart';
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

void main() {
  const account = 'account-1';
  const peer = 'peer-1';
  const device = 'device-1';
  final firstKey = base64Encode([1, 2, 3, 4]);
  final secondKey = base64Encode([5, 6, 7, 8]);

  test('first observation is explicitly unverified and survives recreation', () async {
    final storage = MemorySecretStorage();
    final firstStore = TrustedPeerIdentityStore(storage: storage);
    final first = await firstStore.observe(
      accountId: account,
      peerUserId: peer,
      peerDeviceId: device,
      identityKeyBase64: firstKey,
    );

    expect(first.status, PeerIdentityStatus.firstSeenUnverified);
    expect(first.mayEncrypt, isFalse);

    final restartedStore = TrustedPeerIdentityStore(storage: storage);
    final afterRestart = await restartedStore.observe(
      accountId: account,
      peerUserId: peer,
      peerDeviceId: device,
      identityKeyBase64: firstKey,
    );
    expect(afterRestart.status, PeerIdentityStatus.unchangedUnverified);
    expect(afterRestart.fingerprint, first.fingerprint);
  });

  test('unchanged identity becomes verified only after explicit confirmation', () async {
    final store = TrustedPeerIdentityStore(storage: MemorySecretStorage());
    final observed = await store.observe(
      accountId: account,
      peerUserId: peer,
      peerDeviceId: device,
      identityKeyBase64: firstKey,
    );
    await store.confirmVerified(
      accountId: account,
      peerUserId: peer,
      peerDeviceId: device,
      expectedFingerprint: observed.fingerprint,
    );

    final next = await store.observe(
      accountId: account,
      peerUserId: peer,
      peerDeviceId: device,
      identityKeyBase64: firstKey,
    );
    expect(next.status, PeerIdentityStatus.verified);
    expect(next.mayEncrypt, isTrue);
  });

  test('changed key is held as pending and old fingerprint is not silently replaced', () async {
    final storage = MemorySecretStorage();
    final store = TrustedPeerIdentityStore(storage: storage);
    final first = await store.observe(
      accountId: account,
      peerUserId: peer,
      peerDeviceId: device,
      identityKeyBase64: firstKey,
    );
    await store.confirmVerified(
      accountId: account,
      peerUserId: peer,
      peerDeviceId: device,
      expectedFingerprint: first.fingerprint,
    );

    final changed = await store.observe(
      accountId: account,
      peerUserId: peer,
      peerDeviceId: device,
      identityKeyBase64: secondKey,
    );
    expect(changed.status, PeerIdentityStatus.keyChanged);
    expect(changed.previousFingerprint, first.fingerprint);
    expect(changed.mayEncrypt, isFalse);

    final repeated = await store.observe(
      accountId: account,
      peerUserId: peer,
      peerDeviceId: device,
      identityKeyBase64: secondKey,
    );
    expect(repeated.status, PeerIdentityStatus.keyChanged);
    expect(repeated.previousFingerprint, first.fingerprint);

    await store.confirmVerified(
      accountId: account,
      peerUserId: peer,
      peerDeviceId: device,
      expectedFingerprint: changed.fingerprint,
    );
    final accepted = await store.observe(
      accountId: account,
      peerUserId: peer,
      peerDeviceId: device,
      identityKeyBase64: secondKey,
    );
    expect(accepted.status, PeerIdentityStatus.verified);
  });

  test('stale confirmation cannot accept a different key', () async {
    final store = TrustedPeerIdentityStore(storage: MemorySecretStorage());
    final first = await store.observe(
      accountId: account,
      peerUserId: peer,
      peerDeviceId: device,
      identityKeyBase64: firstKey,
    );
    await store.observe(
      accountId: account,
      peerUserId: peer,
      peerDeviceId: device,
      identityKeyBase64: secondKey,
    );

    await expectLater(
      store.confirmVerified(
        accountId: account,
        peerUserId: peer,
        peerDeviceId: device,
        expectedFingerprint: first.fingerprint,
      ),
      throwsStateError,
    );
  });

  test('a newer third key replaces only the pending candidate and invalidates stale approval', () async {
    final store = TrustedPeerIdentityStore(storage: MemorySecretStorage());
    final thirdKey = base64Encode([9,  10, 11, 12]);
    final first = await store.observe(
      accountId: account,
      peerUserId: peer,
      peerDeviceId: device,
      identityKeyBase64: firstKey,
    );
    await store.confirmVerified(
      accountId: account,
      peerUserId: peer,
      peerDeviceId: device,
      expectedFingerprint: first.fingerprint,
    );

    final second = await store.observe(
      accountId: account,
      peerUserId: peer,
      peerDeviceId: device,
      identityKeyBase64: secondKey,
    );
    final third = await store.observe(
      accountId: account,
      peerUserId: peer,
      peerDeviceId: device,
      identityKeyBase64: thirdKey,
    );

    expect(third.status, PeerIdentityStatus.keyChanged);
    expect(third.previousFingerprint, first.fingerprint);
    expect(third.fingerprint, isNot(second.fingerprint));
    expect(third.mayEncrypt, isFalse);
    await expectLater(
      store.confirmVerified(
        accountId: account,
        peerUserId: peer,
        peerDeviceId: device,
        expectedFingerprint: second.fingerprint,
      ),
      throwsStateError,
    );

    await store.confirmVerified(
      accountId: account,
      peerUserId: peer,
      peerDeviceId: device,
      expectedFingerprint: third.fingerprint,
    );
    final accepted = await store.observe(
      accountId: account,
      peerUserId: peer,
      peerDeviceId: device,
      identityKeyBase64: thirdKey,
    );
    expect(accepted.status, PeerIdentityStatus.verified);
    expect(accepted.mayEncrypt, isTrue);
  });

  test('forgetting a peer device removes only that device identity history', () async {
    final store = TrustedPeerIdentityStore(storage: MemorySecretStorage());
    await store.observe(
      accountId: account,
      peerUserId: peer,
      peerDeviceId: device,
      identityKeyBase64: firstKey,
    );
    await store.observe(
      accountId: account,
      peerUserId: peer,
      peerDeviceId: 'device-2',
      identityKeyBase64: firstKey,
    );

    await store.forgetPeer(
      accountId: account,
      peerUserId: peer,
      peerDeviceId: device,
    );
    final forgotten = await store.observe(
      accountId: account,
      peerUserId: peer,
      peerDeviceId: device,
      identityKeyBase64: firstKey,
    );
    final retained = await store.observe(
      accountId: account,
      peerUserId: peer,
      peerDeviceId: 'device-2',
      identityKeyBase64: firstKey,
    );
    expect(forgotten.status, PeerIdentityStatus.firstSeenUnverified);
    expect(retained.status, PeerIdentityStatus.unchangedUnverified);
  });

  test('identities are isolated by account, peer and device', () async {
    final store = TrustedPeerIdentityStore(storage: MemorySecretStorage());
    await store.observe(
      accountId: account,
      peerUserId: peer,
      peerDeviceId: device,
      identityKeyBase64: firstKey,
    );

    final otherDevice = await store.observe(
      accountId: account,
      peerUserId: peer,
      peerDeviceId: 'device-2',
      identityKeyBase64: firstKey,
    );
    final otherPeer = await store.observe(
      accountId: account,
      peerUserId: 'peer-2',
      peerDeviceId: device,
      identityKeyBase64: firstKey,
    );
    expect(otherDevice.status, PeerIdentityStatus.firstSeenUnverified);
    expect(otherPeer.status, PeerIdentityStatus.firstSeenUnverified);
  });

  test('persists roster-change warnings and detects a lower server revision', () async {
    final storage = MemorySecretStorage();
    final store = TrustedPeerIdentityStore(storage: storage);
    final initial = await store.observeRosterVersion(accountId: account, peerUserId: peer, version: 4);
    expect(initial.changed, isFalse);
    final changed = await store.observeRosterVersion(accountId: account, peerUserId: peer, version: 5);
    expect(changed.changed, isTrue);
    expect(changed.rollbackDetected, isFalse);
    final restarted = TrustedPeerIdentityStore(storage: storage);
    final stillPending = await restarted.observeRosterVersion(accountId: account, peerUserId: peer, version: 5);
    expect(stillPending.changed, isTrue);
    await restarted.acknowledgeRosterVersion(accountId: account, peerUserId: peer, expectedVersion: 5);
    final acknowledged = await restarted.observeRosterVersion(accountId: account, peerUserId: peer, version: 5);
    expect(acknowledged.changed, isFalse);
    final rollback = await restarted.observeRosterVersion(accountId: account, peerUserId: peer, version: 3);
    expect(rollback.rollbackDetected, isTrue);
  });

  test('keeps rollback warning until server revision catches up', () async {
    final storage = MemorySecretStorage();
    final store = TrustedPeerIdentityStore(storage: storage);
    await store.observeRosterVersion(accountId: account, peerUserId: peer, version: 12);

    final rollback = await store.observeRosterVersion(
      accountId: account, peerUserId: peer, version: 10);
    expect(rollback.rollbackDetected, isTrue);

    final afterRestart = TrustedPeerIdentityStore(storage: storage);
    final stillWarned = await afterRestart.observeRosterVersion(
      accountId: account, peerUserId: peer, version: 11);
    expect(stillWarned.rollbackDetected, isTrue);

    final recovered = await afterRestart.observeRosterVersion(
      accountId: account, peerUserId: peer, version: 12);
    expect(recovered.rollbackDetected, isFalse);
  });

  test('does not acknowledge a roster while a rollback warning is active', () async {
    final storage = MemorySecretStorage();
    final store = TrustedPeerIdentityStore(storage: storage);
    await store.observeRosterVersion(accountId: account, peerUserId: peer, version: 12);
    await store.observeRosterVersion(accountId: account, peerUserId: peer, version: 10);

    await expectLater(
      store.acknowledgeRosterVersion(
        accountId: account, peerUserId: peer, expectedVersion: 12),
      throwsStateError,
    );

    final recovered = await store.observeRosterVersion(
      accountId: account, peerUserId: peer, version: 12);
    expect(recovered.rollbackDetected, isFalse);
    await store.acknowledgeRosterVersion(
      accountId: account, peerUserId: peer, expectedVersion: 12);
    final acknowledged = await store.observeRosterVersion(
      accountId: account, peerUserId: peer, version: 12);
    expect(acknowledged.changed, isFalse);
  });

  test('does not acknowledge a roster revision newer than the one reviewed', () async {
    final storage = MemorySecretStorage();
    final store = TrustedPeerIdentityStore(storage: storage);
    await store.observeRosterVersion(accountId: account, peerUserId: peer, version: 8);
    await store.observeRosterVersion(accountId: account, peerUserId: peer, version: 9);
    await expectLater(
      store.acknowledgeRosterVersion(accountId: account, peerUserId: peer, expectedVersion: 8),
      throwsStateError,
    );
    final pending = await store.observeRosterVersion(accountId: account, peerUserId: peer, version: 9);
    expect(pending.changed, isTrue);
  });

  test('rejects malformed base64 and corrupted local records', () async {
    final storage = MemorySecretStorage();
    final store = TrustedPeerIdentityStore(storage: storage);
    expect(() => store.fingerprintFor('not base64!'), throwsFormatException);

    storage.values['chat.peer-identity.v1.YWNjb3VudC0x.cGVlci0x.ZGV2aWNlLTE'] =
        '{broken';
    await expectLater(
      store.observe(
        accountId: account,
        peerUserId: peer,
        peerDeviceId: device,
        identityKeyBase64: firstKey,
      ),
      throwsFormatException,
    );
  });
}
