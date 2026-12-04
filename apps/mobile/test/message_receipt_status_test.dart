import 'package:flutter_test/flutter_test.dart';
import 'package:chat/services/message_receipt_status.dart';

void main() {
  group('MessageReceiptStatus', () {
    const recipients = {'alice', 'bob', 'carol'};

    test('shows sent when there are no receipts', () {
      expect(MessageReceiptStatus.label(message: {}, recipientIds: recipients,
        isGroup: true), 'Sent');
    });

    test('shows group read progress rather than implying everyone saw it', () {
      expect(MessageReceiptStatus.label(message: {'receipts': [
        {'userId': 'alice', 'deliveredAt': '2026-12-04T10:00:00Z', 'readAt': '2026-12-04T10:01:00Z'},
      ]}, recipientIds: recipients, isGroup: true), 'Seen by 1/3');
    });

    test('shows everyone when all group recipients have read', () {
      expect(MessageReceiptStatus.label(message: {'receipts': [
        {'userId': 'alice', 'readAt': '2026-12-04T10:01:00Z'},
        {'userId': 'bob', 'readAt': '2026-12-04T10:02:00Z'},
        {'userId': 'carol', 'deliveredAt': '2026-12-04T10:00:00Z', 'readAt': '2026-12-04T10:03:00Z'},
      ]}, recipientIds: recipients, isGroup: true), 'Seen by everyone');
    });

    test('shows delivered progress for group recipients', () {
      expect(MessageReceiptStatus.label(message: {'receipts': [
        {'userId': 'bob', 'deliveredAt': '2026-12-04T10:00:00Z'},
      ]}, recipientIds: recipients, isGroup: true), 'Delivered to 1/3');
    });

    test('direct conversation uses familiar seen and delivered labels', () {
      expect(MessageReceiptStatus.label(message: {'receipts': [
        {'userId': 'alice', 'readAt': '2026-12-04T10:01:00Z'},
      ]}, recipientIds: {'alice'}, isGroup: false), 'Seen');
      expect(MessageReceiptStatus.label(message: {'receipts': [
        {'userId': 'alice', 'deliveredAt': '2026-12-04T10:00:00Z'},
      ]}, recipientIds: {'alice'}, isGroup: false), 'Delivered');
    });

    test('ignores receipts for users outside the active recipient set', () {
      expect(MessageReceiptStatus.label(message: {'receipts': [
        {'userId': 'former-member', 'readAt': '2026-12-04T10:01:00Z'},
      ]}, recipientIds: recipients, isGroup: true), 'Sent');
    });

    test('does not count duplicate receipts twice', () {
      expect(MessageReceiptStatus.label(message: {'receipts': [
        {'userId': 'alice', 'readAt': '2026-12-04T10:01:00Z'},
        {'userId': 'alice', 'readAt': '2026-12-04T10:02:00Z'},
      ]}, recipientIds: recipients, isGroup: true), 'Seen by 1/3');
    });
  });
}
