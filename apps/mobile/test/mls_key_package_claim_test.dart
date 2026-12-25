import 'dart:convert';
import 'dart:typed_data';

import 'package:flutter_test/flutter_test.dart';
import 'package:chat/services/mls_protocol.dart';

void main() {
  group('MlsKeyPackageClaim', () {
    test('parses opaque canonical base64 package bytes', () {
      final encoded = base64Encode(Uint8List.fromList([1, 2, 3]));
      final claim = MlsKeyPackageClaim.fromJson({
        'deviceId': 'device_1',
        'packageId': 'package_1',
        'packageHash': List.filled(64, 'a').join(),
        'keyPackage': encoded,
      });
      expect(claim.serializedPackage, [1, 2, 3]);
      final returned = claim.serializedPackage;
      returned[0] = 9;
      expect(claim.serializedPackage, [1, 2, 3]);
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

    test('rejects non-canonical and oversized package data', () {
      expect(() => MlsKeyPackageClaim.fromJson({
        'deviceId': 'device_1',
        'packageId': 'package_1',
        'packageHash': List.filled(64, 'a').join(),
        'keyPackage': 'not base64!',
      }), throwsFormatException);
    });
  });
}
