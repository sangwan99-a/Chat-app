class MessageReceiptStatus {
  /// Summarizes per-recipient delivery without exposing message content.
  /// recipientIds must contain the other active conversation members.
  static String label({
    required Map<String, dynamic> message,
    required Set<String> recipientIds,
    required bool isGroup,
  }) {
    final raw = message['receipts'];
    if (raw is! List || raw.isEmpty || recipientIds.isEmpty) return 'Sent';

    final delivered = <String>{};
    final read = <String>{};
    for (final item in raw.whereType<Map>()) {
      final userId = item['userId'];
      if (userId is! String || !recipientIds.contains(userId)) continue;
      if (item['deliveredAt'] != null || item['readAt'] != null) {
        delivered.add(userId);
      }
      if (item['readAt'] != null) read.add(userId);
    }

    final total = recipientIds.length;
    if (read.length == total) return isGroup ? 'Seen by everyone' : 'Seen';
    if (read.isNotEmpty) return 'Seen by ${read.length}/$total';
    if (delivered.length == total) return isGroup ? 'Delivered to everyone' : 'Delivered';
    if (delivered.isNotEmpty) return 'Delivered to ${delivered.length}/$total';
    return 'Sent';
  }
}
