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
          serializedMessage: Uint8List(maxMlsApplicationMessageBytes + 1),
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

    test('accepts the exact 256 KiB application-message boundary', () {\n      final envelope = MlsApplicationEnvelope(\n        envelopeId: 'env_boundary',\n        protocolVersion: 1,\n        serializedMessage: Uint8List(maxMlsApplicationMessageBytes),\n      );\n      expect(envelope.serializedMessage, hasLength(maxMlsApplicationMessageBytes));\n    });\n\n    test('rejects unsupported versions and empty messages', () {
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


    test('rejects credential expiry outside supported epoch range', () {
      expect(
        () => MlsDeviceCredential(
          accountId: 'account_1',
          deviceId: 'device_1',
          credentialVersion: 1,
          mlsCredential: Uint8List.fromList([1]),
          serverAttestation: Uint8List.fromList([2]),
          expiresAtEpochSeconds: 0,
        ),
        throwsArgumentError,
      );
      expect(
        () => MlsDeviceCredential(
          accountId: 'account_1',
          deviceId: 'device_1',
          credentialVersion: 1,
          mlsCredential: Uint8List.fromList([1]),
          serverAttestation: Uint8List.fromList([2]),
          expiresAtEpochSeconds: 253402300800,
        ),
        throwsArgumentError,
      );
    });
\n    test('rejects unsafe identifiers and missing attestation', () {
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


  test('rejects an MLS group snapshot larger than 16 MiB', () {
    expect(
      () => MlsGroupSnapshot(
        groupId: Uint8List.fromList([1]),
        revision: 0,
        serializedState: Uint8List((16 * 1024 * 1024) + 1),
      ),
      throwsArgumentError,
    );
  });
\n  group('MlsKeyPackageClaim', () {
    test('accepts only canonical bytes with a matching SHA-256 digest', () {
      final bytes = <int>[1, 2, 3];
      final claim = MlsKeyPackageClaim.fromJson({
        'deviceId': 'device_1',
        'packageId': 'package_1',
        'packageHash': sha256.convert(bytes).toString(),
        'keyPackage': base64Encode(bytes),
      });
      expect(claim.serializedPackage, bytes);
    });

    test('rejects mismatched digests and non-canonical Base64', () {
      final bytes = <int>[1, 2, 3];
      final valid = {
        'deviceId': 'device_1',
        'packageId': 'package_1',
        'packageHash': sha256.convert(bytes).toString(),
        'keyPackage': base64Encode(bytes),
      };
      expect(() => MlsKeyPackageClaim.fromJson({
        ...valid,
        'packageHash': List.filled(64, '0').join(),
      }), throwsFormatException);
      expect(() => MlsKeyPackageClaim.fromJson({
        ...valid,
        'keyPackage': 'AQI',
      }), throwsFormatException);
    });


    test('accepts a 24 KiB KeyPackage and rejects one byte over', () {
      final maximum = Uint8List(24 * 1024);
      final valid = MlsKeyPackageClaim(
        deviceId: 'device_1',
        packageId: 'package_1',
        packageHash: sha256.convert(maximum).toString(),
        serializedPackage: maximum,
      );
      expect(valid.serializedPackage, hasLength(24 * 1024));

      final oversized = Uint8List((24 * 1024) + 1);
      expect(
        () => MlsKeyPackageClaim(
          deviceId: 'device_1',
          packageId: 'package_1',
          packageHash: sha256.convert(oversized).toString(),
          serializedPackage: oversized,
        ),
        throwsArgumentError,
      );
    });
\n    test('defensively copies package bytes', () {
      final bytes = Uint8List.fromList([1, 2, 3]);
      final claim = MlsKeyPackageClaim(
        deviceId: 'device_1',
        packageId: 'package_1',
        packageHash: sha256.convert(bytes).toString(),
        serializedPackage: bytes,
      );
      bytes[0] = 9;
      expect(claim.serializedPackage, [1, 2, 3]);
    });
  });

  group('MlsRelayEvent', () {
    Map<String, dynamic> eventJson({
      String payload = 'AQID',
      String? digest,
    }) => {
      'id': '00000000-0000-4000-8000-000000000001',
      'conversationId': '00000000-0000-4000-8000-000000000002',
      'senderId': '00000000-0000-4000-8000-000000000003',
      'senderDeviceId': '00000000-0000-4000-8000-000000000004',
      'clientEventId': 'client_event_1',
      'eventType': 'WELCOME',
      'epoch': 2,
      'payloadSha256': digest ?? sha256.convert([1, 2, 3]).toString(),
      'payload': payload,
      'createdAt': '2026-12-25T10:00:00.000Z',
    };

    test('rejects relay payloads with a mismatched digest', () {
      expect(() => MlsRelayEvent.fromJson(eventJson(
        digest: List.filled(64, 'f').join(),
      )), throwsFormatException);
    });

    test('rejects non-canonical Base64 and unsupported event types', () {
      expect(() => MlsRelayEvent.fromJson(eventJson(payload: 'AQI')),
        throwsFormatException);
      expect(() => MlsRelayEvent.fromJson({
        ...eventJson(),
        'eventType': 'APPLICATION',
      }), throwsFormatException);
    });


    test('accepts the exact 256 KiB relay payload boundary', () {
      final bytes = Uint8List(maxMlsRelayEventBytes);
      final json = eventJson(
        payload: base64Encode(bytes),
        digest: sha256.convert(bytes).toString(),
      );
      final event = MlsRelayEvent.fromJson(json);
      expect(event.payload, hasLength(maxMlsRelayEventBytes));
    });

    test('rejects relay payloads one byte above 256 KiB', () {
      final bytes = Uint8List(maxMlsRelayEventBytes + 1);
      final json = eventJson(
        payload: base64Encode(bytes),
        digest: sha256.convert(bytes).toString(),
      );
      expect(() => MlsRelayEvent.fromJson(json), throwsFormatException);
    });

    test('rejects malformed event UUIDs and oversized encoded input early', () {
      expect(
        () => MlsRelayEvent.fromJson({
          ...eventJson(),
          'senderDeviceId': 'not-a-uuid',
        }),
        throwsFormatException,
      );
      expect(
        () => MlsRelayEvent.fromJson({
          ...eventJson(),
          'payload': List<String>.filled(maxMlsRelayEventBase64Characters + 1, 'A').join(),
        }),
        throwsFormatException,
      );
    });
\n    test('defensively copies payload bytes', () {
      final source = Uint8List.fromList([1, 2, 3]);
      final digest = sha256.convert(source).toString();
      final event = MlsRelayEvent(
        id: '00000000-0000-4000-8000-000000000001',
        conversationId: '00000000-0000-4000-8000-000000000002',
        senderId: '00000000-0000-4000-8000-000000000003',
        senderDeviceId: '00000000-0000-4000-8000-000000000004',
        clientEventId: 'client_event_1',
        eventType: 'COMMIT',
        epoch: 3,
        payloadSha256: digest,
        payload: source,
        createdAt: DateTime.utc(2026, 12, 25),
      );
      source[0] = 9;
      final returned = event.payload;
      returned[1] = 8;
      expect(event.payload, [1, 2, 3]);
    });

    test('rejects unsafe cursors, duplicate events, and pages larger than fifty', () {
      expect(() => MlsRelayEventPage(events: const [], nextCursor: '../cursor'),
        throwsArgumentError);
      final event = MlsRelayEvent.fromJson(eventJson());
      expect(() => MlsRelayEventPage(
        events: List<MlsRelayEvent>.filled(51, event),
        nextCursor: null,
      ), throwsArgumentError);
      expect(() => MlsRelayEventPage(
        events: [event, event],
        nextCursor: null,
      ), throwsArgumentError);
    });


    test('rejects invalid timestamps and negative MLS epochs', () {
      expect(
        () => MlsRelayEvent.fromJson({
          ...eventJson(),
          'createdAt': 'not-a-timestamp',
        }),
        throwsFormatException,
      );
      expect(
        () => MlsRelayEvent.fromJson({
          ...eventJson(),
          'epoch': -1,
        }),
        throwsFormatException,
      );
    });

    test('rejects a cursor on an empty event page', () {
      expect(
        () => MlsRelayEventPage(
          events: const [],
          nextCursor: '00000000-0000-4000-8000-000000000001',
        ),
        throwsArgumentError,
      );
    });
\n    test('requires next cursor to match the final returned event', () {
      final event = MlsRelayEvent.fromJson(eventJson());
      expect(() => MlsRelayEventPage(
        events: [event],
        nextCursor: '00000000-0000-4000-8000-000000000099',
      ), throwsArgumentError);
      expect(MlsRelayEventPage(
        events: [event],
        nextCursor: event.id,
      ).nextCursor, event.id);
    });
  });

}
