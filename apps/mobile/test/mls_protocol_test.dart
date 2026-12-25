import 'dart:convert';
import 'dart:typed_data';

import 'package:crypto/crypto.dart';

import 'package:flutter_test/flutter_test.dart';
import 'package:chat/services/mls_protocol.dart';

void main() {
  group('MlsApplicationEnvelope', () {
    test('defensively copies serialized message bytes', () {
      final source = Uint8List.fromList([1, 2, 3]);
      final envelope = MlsApplicationEnvelope(
        envelopeId: 'env_1',
        protocolVersion: 1,
        serializedMessage: source,
      );
      source[0] = 9;
      expect(envelope.serializedMessage, [1, 2, 3]);
      final returned = envelope.serializedMessage;
      returned[1] = 9;
      expect(envelope.serializedMessage, [1, 2, 3]);
    });

    test('rejects oversized application messages and unsafe envelope IDs', () {
      expect(
        () => MlsApplicationEnvelope(
          envelopeId: 'env_1',
          protocolVersion: 1,
          serializedMessage: Uint8List(16 * 1024 * 1024 + 1),
        ),
        throwsArgumentError,
      );
      expect(
        () => MlsApplicationEnvelope(
          envelopeId: '../env',
          protocolVersion: 1,
          serializedMessage: Uint8List.fromList([1]),
        ),
        throwsArgumentError,
      );
    });

    test('rejects unsupported versions and empty messages', () {
      expect(
        () => MlsApplicationEnvelope(
          envelopeId: 'env_1',
          protocolVersion: 2,
          serializedMessage: Uint8List.fromList([1]),
        ),
        throwsArgumentError,
      );
      expect(
        () => MlsApplicationEnvelope(
          envelopeId: 'env_1',
          protocolVersion: 1,
          serializedMessage: Uint8List(0),
        ),
        throwsArgumentError,
      );
    });
  });

  group('MlsDeviceCredential', () {
    test('defensively copies credential and attestation', () {
      final credential = Uint8List.fromList([1, 2]);
      final attestation = Uint8List.fromList([3, 4]);
      final value = MlsDeviceCredential(
        accountId: 'account_1',
        deviceId: 'device_1',
        credentialVersion: 1,
        mlsCredential: credential,
        serverAttestation: attestation,
        expiresAtEpochSeconds: 1900000000,
      );
      credential[0] = 8;
      attestation[0] = 8;
      expect(value.mlsCredential, [1, 2]);
      expect(value.serverAttestation, [3, 4]);
    });

    test('rejects unsafe identifiers and missing attestation', () {
      expect(
        () => MlsDeviceCredential(
          accountId: '../account',
          deviceId: 'device_1',
          credentialVersion: 1,
          mlsCredential: Uint8List.fromList([1]),
          serverAttestation: Uint8List.fromList([2]),
          expiresAtEpochSeconds: 1900000000,
        ),
        throwsArgumentError,
      );
      expect(
        () => MlsDeviceCredential(
          accountId: 'account_1',
          deviceId: 'device_1',
          credentialVersion: 1,
          mlsCredential: Uint8List.fromList([1]),
          serverAttestation: Uint8List(0),
          expiresAtEpochSeconds: 1900000000,
        ),
        throwsArgumentError,
      );
    });
  });

  test('MLS group snapshot protects opaque state from mutation', () {
    final groupId = Uint8List.fromList([5, 6]);
    final state = Uint8List.fromList([7, 8]);
    final snapshot = MlsGroupSnapshot(
      groupId: groupId,
      revision: 3,
      serializedState: state,
    );
    groupId[0] = 0;
    state[0] = 0;
    expect(snapshot.groupId, [5, 6]);
    expect(snapshot.serializedState, [7, 8]);
  });
}
