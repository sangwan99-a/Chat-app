class ConversationList {
  const ConversationList._();

  static List<Map<String, dynamic>> filter(
    List<Map<String, dynamic>> conversations,
    String rawQuery,
  ) {
    final query = rawQuery.trim().toLowerCase();
    if (query.isEmpty) return List<Map<String, dynamic>>.of(conversations);
    return conversations.where((conversation) {
      final fields = <String>[
        conversation['title'] as String? ?? '',
      ];
      final memberships = conversation['memberships'];
      if (memberships is List) {
        for (final membership in memberships.whereType<Map>()) {
          final user = membership['user'];
          if (user is Map) {
            fields.add(user['username'] as String? ?? '');
            fields.add(user['displayName'] as String? ?? '');
          }
        }
      }
      return fields.any((field) => field.toLowerCase().contains(query));
    }).toList();
  }

  /// Preview text is deliberately derived only from message kind and time.
  /// Ciphertext and message bodies are never searched or rendered here.
  static String preview(Map<String, dynamic> conversation) {
    final messages = conversation['messages'];
    if (messages is! List || messages.isEmpty || messages.first is! Map) {
      return 'No messages yet';
    }
    final latest = messages.first as Map;
    final label = switch (latest['kind']) {
      'IMAGE' => 'Encrypted image',
      'VIDEO' => 'Encrypted video',
      'AUDIO' => 'Encrypted audio',
      'FILE' => 'Encrypted file',
      _ => 'Encrypted message',
    };
    final createdAt = DateTime.tryParse(latest['createdAt']?.toString() ?? '');
    if (createdAt == null) return label;
    final local = createdAt.toLocal();
    final time = '${local.hour.toString().padLeft(2, '0')}:${local.minute.toString().padLeft(2, '0')}';
    return '$label · $time';
  }
}
