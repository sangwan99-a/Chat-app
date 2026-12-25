import 'dart:convert';
import 'dart:typed_data';

import 'package:crypto/crypto.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:chat/services/mls_protocol.dart';

void main() {
  group('MlsKeyPackageClaim', () {
    test('parses a canonical package and verifies its SHA-256 digest', () {
      final bytes = Uint8List.fromList([1, 2, 3]);
      final encoded = base64Encode(bytes);
      final hash = sha256.convert(bytes).toString();
      final claim = MlsKeyPackageClaim.fromJson({
        'deviceId': 'device_1',
        'packageId': 'package_1',
        'packageHash': hash,
        'keyPackage': encoded,
      });
      expect(claim.serializedPackage, bytes);
      final returned = claim.serializedPackage;
      returned[0] = 9;
      expect(claim.serializedPackage, bytes);
    });

    test('rejects malformed identifiers and hashes', () {
      expect(() => MlsKeyPackageClaim.fromJson({
        'deviceId': '../device',
        'packageId': 'package_1',
        'packageHash': List.filled(64, 'a').join(),
        'keyPackage': base64Encode([1]),
      }), throwsFormatException);
      expect(() => MlsKeyPackageClaim.fromJson({
        'deviceId': 'device_1',
        'packageId': 'package_1',
        'packageHash': 'bad',
        'keyPackage': base64Encode([1]),
      }), throwsFormatException);
    });

    test('rejects a correctly shaped but incorrect digest', () {
      final bytes = [1, 2, 3];
      expect(() => MlsKeyPackageClaim.fromJson({
        'deviceId': 'device_1',
        'packageId': 'package_1',
        'packageHash': List.filled(64, 'a').join(),
        'keyPackage': base64Encode(bytes),
      }), throwsFormatException);
    });

    test('rejects non-canonical and oversized package data', () {
      expect(() => MlsKeyPackageClaim.fromJson({
        'deviceId': 'device_1',
        'packageId': 'package_1',
        'packageHash': sha256.convert([1]).toString(),
        'keyPackage': 'not base64!',
      }), throwsFormatException);
    });
  });
}
