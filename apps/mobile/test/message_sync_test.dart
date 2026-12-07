import 'package:flutter_test/flutter_test.dart';
import 'package:chat/services/message_sync.dart';

void main() {
  group('mergeLatestMessages', () {
    test('reconciles server state for messages received before disconnect', () {
      final existing = [
        {'id': 'old', 'createdAt': '2026-12-01T10:00:00Z', 'ciphertext': 'opaque'},
        {'id': 'changed', 'createdAt': '2026-12-01T10:01:00Z', 'deletedAt': null,
          'ciphertext': 'stale', 'reactions': <dynamic>[]},
      ];
      final latest = [
        {'id': 'changed', 'createdAt': '2026-12-01T10:01:00Z',
          'deletedAt': '2026-12-01T10:02:00Z', 'ciphertext': '',
          'reactions': <dynamic>[], 'receipts': <dynamic>[]},
      ];

      final result = mergeLatestMessages(existing, latest);

      expect(result, hasLength(2));
      expect(result.first['id'], 'old');
      expect(result.last['deletedAt'], isNotNull);
      expect(result.last['ciphertext'], '');
      expect(result.last.containsKey('receipts'), isTrue);
    });

    test('appends unseen latest messages chronologically without socket duplicates', () {
      final existing = [
        {'id': 'one', 'createdAt': '2026-12-01T10:00:00Z'},
        {'id': 'two', 'createdAt': '2026-12-01T10:01:00Z'},
      ];
      final latest = [
        {'id': 'four', 'createdAt': '2026-12-01T10:03:00Z'},
        {'id': 'three', 'createdAt': '2026-12-01T10:02:00Z'},
        {'id': 'two', 'createdAt': '2026-12-01T10:01:00Z', 'serverVersion': 2},
      ];

      final result = mergeLatestMessages(existing, latest);

      expect(result.map((message) => message['id']).toList(),
        ['one', 'two', 'three', 'four']);
      expect(result[1]['serverVersion'], 2);
    });

    test('preserves older locally paginated history and ignores invalid IDs', () {
      final existing = [
        {'id': 'older'},
        {'id': 'latest'},
      ];
      final result = mergeLatestMessages(existing, [
        {'id': null, 'ciphertext': 'invalid'},
        {'id': '', 'ciphertext': 'invalid'},
        {'id': 'latest', 'serverState': true},
      ]);

      expect(result, hasLength(2));
      expect(result.first['id'], 'older');
      expect(result.last['serverState'], isTrue);
    });
  });
}
