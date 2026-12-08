import 'dart:typed_data';

import 'package:chat/services/e2ee_protocol.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  test('public key bundle copies bytes and requires complete prekey metadata', () {
    final identity = Uint8List.fromList([1, 2, 3]);
    final bundle = E2eePublicKeyBundle(
      accountId: 'account_1',
      deviceId: 'device_1',
      identityKey: identity,
      signedPreKey: Uint8List.fromList([4]),
      signedPreKeyId: 1,
      signedPreKeySignature: Uint8List.fromList([5]),
    );

    identity[0] = 99;
    expect(bundle.identityKey, orderedEquals([1, 2, 3]));
    expect(
      () => E2eePublicKeyBundle(
        accountId: 'account',
        deviceId: 'device',
        identityKey: Uint8List.fromList([1]),
        signedPreKey: Uint8List.fromList([2]),
        signedPreKeyId: 1,
        signedPreKeySignature: Uint8List.fromList([3]),
        oneTimePreKey: Uint8List.fromList([4]),
      ),
      throwsArgumentError,
    );
  });

  test('prekey IDs must match the server positive 32-bit range', () {
    expect(
      () => E2eePublicKeyBundle(
        accountId: 'account',
        deviceId: 'device',
        identityKey: Uint8List.fromList([1]),
        signedPreKey: Uint8List.fromList([2]),
        signedPreKeyId: 0,
        signedPreKeySignature: Uint8List.fromList([3]),
      ),
      throwsArgumentError,
    );
    expect(
      () => E2eePublicKeyBundle(
        accountId: 'account',
        deviceId: 'device',
        identityKey: Uint8List.fromList([1]),
        signedPreKey: Uint8List.fromList([2]),
        signedPreKeyId: 1,
        signedPreKeySignature: Uint8List.fromList([3]),
        oneTimePreKey: Uint8List.fromList([4]),
        oneTimePreKeyId: 2_147_483_648,
      ),
      throwsArgumentError,
    );
  });

  test('ciphertext envelope rejects empty ciphertext and invalid protocol version', () {
    expect(
      () => E2eeCiphertextEnvelope(
        envelopeId: 'env_1',
        protocolVersion: 1,
        ciphertext: Uint8List(0),
      ),
      throwsArgumentError,
    );
    expect(
      () => E2eeCiphertextEnvelope(
        envelopeId: 'env_1',
        protocolVersion: 0,
        ciphertext: Uint8List.fromList([1]),
      ),
      throwsArgumentError,
    );
  });

  test('session snapshot defensively copies opaque state', () {
    final state = Uint8List.fromList([7, 8, 9]);
    final snapshot = E2eeSessionSnapshot(
      sessionId: 'session_1',
      revision: 3,
      opaqueState: state,
    );

    state[0] = 0;
    expect(snapshot.opaqueState, orderedEquals([7, 8, 9]));
  });

  test('rejects unsafe identifiers before they can become storage keys', () {
    expect(
      () => E2eeSessionSnapshot(
        sessionId: '../other-account',
        revision: 0,
        opaqueState: Uint8List.fromList([1]),
      ),
      throwsArgumentError,
    );
  });
}
