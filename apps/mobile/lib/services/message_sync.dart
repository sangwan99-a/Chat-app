/// Reconciles the newest server page with the locally loaded chronological history.
/// Existing records are replaced with authoritative server state so deletes,
/// reactions, pins and receipts missed while offline are reflected after reconnect.
/// Older locally loaded pages are retained, and newly arrived records are appended
/// in chronological order without duplicating messages already received by sockets.
List<Map<String, dynamic>> mergeLatestMessages(
  List<Map<String, dynamic>> existing,
  List<Map<String, dynamic>> latestPage,
) {
  final merged = existing.map((message) => Map<String, dynamic>.from(message)).toList();
  final indexById = <String, int>{};
  for (var index = 0; index < merged.length; index++) {
    final id = merged[index]['id'];
    if (id is String && id.isNotEmpty) indexById[id] = index;
  }

  // The API returns newest-first; reverse it before appending new messages.
  for (final message in latestPage.reversed) {
    final id = message['id'];
    if (id is! String || id.isEmpty) continue;
    final replacement = Map<String, dynamic>.from(message);
    final existingIndex = indexById[id];
    if (existingIndex == null) {
      indexById[id] = merged.length;
      merged.add(replacement);
    } else {
      merged[existingIndex] = replacement;
    }
  }
  return merged;
}
