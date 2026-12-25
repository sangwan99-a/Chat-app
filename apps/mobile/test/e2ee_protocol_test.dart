import 'dart:typed_data';

import 'package:chat/services/e2ee_protocol.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  sessionSnapshotBoundsTests();
  test('public key bundle defensively copies constructor inputs and getters', () {
    final identity = Uint8List.fromList([1, 2]);
    final signed = Uint8List.fromList([3, 4]);
    final signature = Uint8List.fromList([5, 6]);
    final oneTime = Uint8List.fromList([7, 8]);
    final bundle = E2eePublicKeyBundle(
      accountId: 'account',
      deviceId: 'device',
      identityKey: identity,
      signedPreKey: signed,
      signedPreKeyId: 1,
      signedPreKeySignature: signature,
      oneTimePreKey: oneTime,
      oneTimePreKeyId: 2,
    );

    identity[0] = 99;
    signed[0] = 99;
    signature[0] = 99;
    oneTime[0] = 99;
    bundle.identityKey[0] = 88;
    bundle.signedPreKey[0] = 88;
    bundle.signedPreKeySignature[0] = 88;
    bundle.oneTimePreKey![0] = 88;

    expect(bundle.identityKey, orderedEquals([1, 2]));
    expect(bundle.signedPreKey, orderedEquals([3, 4]));
    expect(bundle.signedPreKeySignature, orderedEquals([5, 6]));
    expect(bundle.oneTimePreKey, orderedEquals([7, 8]));
  });

  test('public key bundle enforces API-compatible positive prekey IDs', () {
    E2eePublicKeyBundle valid({
      required int signedId,
      int? oneTimeId,
    }) => E2eePublicKeyBundle(
      accountId: 'account',
      deviceId: 'device',
      identityKey: Uint8List.fromList([1]),
      signedPreKey: Uint8List.fromList([2]),
      signedPreKeyId: signedId,
      signedPreKeySignature: Uint8List.fromList([3]),
      oneTimePreKey: oneTimeId == null ? null : Uint8List.fromList([4]),
      oneTimePreKeyId: oneTimeId,
    );

    expect(() => valid(signedId: 0), throwsArgumentError);
    expect(() => valid(signedId: 2_147_483_648), throwsArgumentError);
    expect(() => valid(signedId: 1, oneTimeId: 0), throwsArgumentError);
    expect(() => valid(signedId: 1, oneTimeId: 2_147_483_648), throwsArgumentError);
    expect(valid(signedId: 1, oneTimeId: 2).signedPreKeyId, 1);
  });

  test('ciphertext envelope protects bytes from caller mutation', () {
    final input = Uint8List.fromList([10, 11]);
    final envelope = E2eeCiphertextEnvelope(
      envelopeId: 'envelope-1',
      protocolVersion: 1,
      ciphertext: input,
    );
    input[0] = 99;
    envelope.ciphertext[0] = 88;
    expect(envelope.ciphertext, orderedEquals([10, 11]));
  });

  test('encrypted attachment defensively copies ciphertext, manifest and key wraps', () {
    final ciphertext = Uint8List.fromList([1, 2]);
    final manifest = Uint8List.fromList([3, 4]);
    final keyWrap = Uint8List.fromList([5, 6]);
    final attachment = E2eeEncryptedAttachment(
      ciphertext: ciphertext,
      encryptedManifest: manifest,
      recipientKeyEnvelopes: {'device_1': keyWrap},
    );
    ciphertext[0] = 90;
    manifest[0] = 90;
    keyWrap[0] = 90;
    attachment.ciphertext[0] = 80;
    attachment.encryptedManifest[0] = 80;
    attachment.recipientKeyEnvelopes['device_1']![0] = 80;
    expect(attachment.ciphertext, [1, 2]);
    expect(attachment.encryptedManifest, [3, 4]);
    expect(attachment.recipientKeyEnvelopes['device_1'], [5, 6]);
  });

  test('encrypted attachment rejects missing payloads and unsafe recipient IDs', () {
    expect(() => E2eeEncryptedAttachment(
      ciphertext: Uint8List(0),
      encryptedManifest: Uint8List.fromList([1]),
      recipientKeyEnvelopes: {'device_1': Uint8List.fromList([2])},
    ), throwsArgumentError);
    expect(() => E2eeEncryptedAttachment(
      ciphertext: Uint8List.fromList([1]),
      encryptedManifest: Uint8List(0),
      recipientKeyEnvelopes: {'device_1': Uint8List.fromList([2])},
    ), throwsArgumentError);
    expect(() => E2eeEncryptedAttachment(
      ciphertext: Uint8List.fromList([1]),
      encryptedManifest: Uint8List.fromList([2]),
      recipientKeyEnvelopes: {},
    ), throwsArgumentError);
    expect(() => E2eeEncryptedAttachment(
      ciphertext: Uint8List.fromList([1]),
      encryptedManifest: Uint8List.fromList([2]),
      recipientKeyEnvelopes: {'bad.device': Uint8List.fromList([3])},
    ), throwsArgumentError);
  });

  test('decrypted attachment rejects unsafe names and empty plaintext', () {
    expect(() => E2eeDecryptedAttachment(
      plaintext: Uint8List.fromList([1]),
      fileName: '../secret.txt',
      mediaType: 'text/plain',
    ), throwsArgumentError);
    expect(() => E2eeDecryptedAttachment(
      plaintext: Uint8List.fromList([1]),
      fileName: 'folder\\\\secret.txt',
      mediaType: 'text/plain',
    ), throwsArgumentError);
    expect(() => E2eeDecryptedAttachment(
      plaintext: Uint8List(0),
      fileName: 'safe.txt',
      mediaType: 'text/plain',
    ), throwsArgumentError);
  });

  test('session snapshot protects opaque state from caller mutation', () {
    final input = Uint8List.fromList([20, 21]);
    final snapshot = E2eeSessionSnapshot(
      sessionId: 'session-1',
      revision: 0,
      opaqueState: input,
    );
    input[0] = 99;
    snapshot.opaqueState[0] = 88;
    expect(snapshot.opaqueState, orderedEquals([20, 21]));
  });

  test('rejects invalid identifiers and empty cryptographic payloads', () {
    expect(
      () => E2eeCiphertextEnvelope(
        envelopeId: 'unsafe.id',
        protocolVersion: 1,
        ciphertext: Uint8List.fromList([1]),
      ),
      throwsArgumentError,
    );
    expect(
      () => E2eeCiphertextEnvelope(
        envelopeId: 'envelope',
        protocolVersion: 1,
        ciphertext: Uint8List(0),
      ),
      throwsArgumentError,
    );
    expect(
      () => E2eeSessionSnapshot(
        sessionId: 'session',
        revision: 0,
        opaqueState: Uint8List(0),
      ),
      throwsArgumentError,
    );
  });
}


void sessionSnapshotBoundsTests() {
  test('session snapshot rejects empty and oversized opaque state', () {
    expect(() => E2eeSessionSnapshot(sessionId: 'session-1', revision: 0, opaqueState: Uint8List(0)), throwsArgumentError);
    expect(() => E2eeSessionSnapshot(sessionId: 'session-1', revision: 0, opaqueState: Uint8List(16 * 1024 * 1024 + 1)), throwsArgumentError);
  });
}
