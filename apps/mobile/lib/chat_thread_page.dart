// ignore_for_file: deprecated_member_use
import 'dart:async';
import 'dart:convert';
import 'dart:typed_data';
import 'package:file_picker/file_picker.dart';
import 'package:flutter/material.dart';
import 'services/chat_api.dart';
import 'services/realtime_client.dart';
import 'services/message_receipt_status.dart';
import 'services/conversation_draft_store.dart';
import 'services/message_sync.dart';
import 'services/trusted_peer_identity_store.dart';

class _PeerDeviceIdentityStatus {
  const _PeerDeviceIdentityStatus({
    required this.deviceId,
    required this.label,
    required this.observation,
  });

  final String deviceId;
  final String label;
  final PeerIdentityObservation observation;
}

class ChatThreadPage extends StatefulWidget {
  const ChatThreadPage({super.key, required this.api, required this.conversation, this.draftStore});
  final ChatApi api;
  final Map<String, dynamic> conversation;
  final ConversationDraftStore? draftStore;
  @override
  State<ChatThreadPage> createState() => _ChatThreadPageState();
}

class _ChatThreadPageState extends State<ChatThreadPage> with WidgetsBindingObserver {
  late Future<List<Map<String, dynamic>>> _history;
  RealtimeClient? _realtime;
  StreamSubscription<Map<String, dynamic>>? _messageSubscription;
  StreamSubscription<Map<String, dynamic>>? _receiptSubscription;
  StreamSubscription<Map<String, dynamic>>? _deletionSubscription;
  StreamSubscription<Map<String, dynamic>>? _reactionSubscription;
  StreamSubscription<Map<String, dynamic>>? _pinSubscription;
  StreamSubscription<bool>? _connectionSubscription;
  StreamSubscription<Map<String, dynamic>>? _presenceUpdateSubscription;
  StreamSubscription<Map<String, dynamic>>? _presenceSnapshotSubscription;
  final List<Map<String, dynamic>> _messages = [];
  List<Map<String, dynamic>> _pinnedMessages = [];
  bool _loadingPinned = false;
  late final ConversationDraftStore _draftStore = widget.draftStore ?? SecureConversationDraftStore();
  final TextEditingController _draftController = TextEditingController();
  bool _draftLoaded = false;
  bool _draftBusy = false;
  bool _sending = false;
  bool _pickingAttachment = false;
  PlatformFile? _selectedAttachment;
  String? _draftError;
  Timer? _draftSaveTimer;
  Future<void> _draftWriteQueue = Future<void>.value();
  static const Duration _draftAutosaveDelay = Duration(milliseconds: 700);
  final Set<String> _receiptRequests = {};
  bool _connected = false;
  bool _presenceKnown = false;
  final Set<String> _onlineUserIds = {};
  bool _loadingMore = false;
  bool _hasMoreHistory = true;
  String? _error;
  String? _currentUserId;
  final TrustedPeerIdentityStore _peerIdentityStore = TrustedPeerIdentityStore();
  List<_PeerDeviceIdentityStatus> _peerIdentityStatuses = [];
  List<Map<String, dynamic>> _revokedPeerDevices = [];
  bool _peerRosterChanged = false;
  bool _peerRosterRollbackDetected = false;
  int? _peerRosterVersion;
  bool _peerIdentityLoading = false;
  bool _peerIdentityRefreshQueued = false;
  String? _peerIdentityError;
  String get _conversationId => widget.conversation['id'] as String;
  static const _reactionEmojis = ['👍', '❤️', '😂', '😮', '😢', '🙏', '🔥', '👏'];

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _history = _loadHistory();
    _loadDraft();
    _startRealtime();
  }

  Future<List<Map<String, dynamic>>> _loadHistory() async {
    try {
      final profile = await widget.api.me();
      _currentUserId = (profile['user'] as Map<String, dynamic>?)?['id'] as String?;
      await _loadPeerBlockState();
      final page = await widget.api.messagesPage(_conversationId);
      await _refreshPinnedMessages();
      if (mounted) setState(() {
        _messages..clear()..addAll(page.messages.reversed);
        _hasMoreHistory = page.hasMore;
        _error = null;
      });
      await _markIncomingRead(page.messages);
      return page.messages;
    } catch (error) {
      if (mounted) setState(() => _error = error.toString());
      rethrow;
    }
  }

  Future<void> _loadDraft() async {
    try {
      final draft = await _draftStore.read(_conversationId);
      if (!mounted) return;
      _draftController.text = draft ?? '';
      _draftController.addListener(_onDraftChanged);
      setState(() { _draftLoaded = true; _draftError = null; });
    } catch (_) {
      if (!mounted) return;
      _draftController.addListener(_onDraftChanged);
      setState(() { _draftLoaded = true; _draftError = 'Could not load this device’s saved draft.'; });
    }
  }

  void _onDraftChanged() {
    if (mounted) setState(() {});
    if (!_draftLoaded || _draftBusy) return;
    _draftSaveTimer?.cancel();
    _draftSaveTimer = Timer(_draftAutosaveDelay, () {
      _autosaveDraft(_draftController.text);
    });
  }

  Future<void> _autosaveDraft(String text) async {
    try {
      await _enqueueDraftWrite(text);
      if (mounted) setState(() => _draftError = null);
    } catch (_) {
      if (mounted) setState(() => _draftError = 'Auto-save failed. Your text is still here; try Save draft again.');
    }
  }

  Future<void> _enqueueDraftWrite(String text) {
    final conversationId = _conversationId;
    final write = _draftWriteQueue.then((_) => _draftStore.save(conversationId, text));
    // Keep the queue usable after a failed write while returning this write's
    // error to callers that explicitly await it.
    _draftWriteQueue = write.catchError((Object _) {});
    return write;
  }

  Future<void> _saveDraft() async {
    if (_draftBusy || !_draftLoaded) return;
    _draftSaveTimer?.cancel();
    final text = _draftController.text;
    setState(() => _draftBusy = true);
    try {
      await _enqueueDraftWrite(text);
      if (!mounted) return;
      setState(() => _draftError = null);
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(
        content: Text(text.trim().isEmpty ? 'Draft cleared.' : 'Draft saved securely on this device.')));
    } catch (_) {
      if (mounted) setState(() => _draftError = 'Could not save the draft. Check this device’s secure storage.');
    } finally {
      if (mounted) setState(() => _draftBusy = false);
    }
  }

  Future<void> _clearDraft() async {
    if (_draftBusy || !_draftLoaded) return;
    _draftController.clear();
    await _saveDraft();
  }

  Future<void> _markIncomingRead(Iterable<Map<String, dynamic>> messages) async {
    final userId = _currentUserId;
    if (userId == null) return;
    final pending = messages.where((message) {
      final id = message['id'];
      return message['senderId'] != userId && id is String &&
          _receiptRequests.add(id);
    }).toList();
    await Future.wait(pending.map((message) async {
      try {
        await widget.api.recordReceipt(conversationId: _conversationId,
          messageId: message['id'] as String, status: 'read');
      } catch (_) {
        _receiptRequests.remove(message['id']);
      }
    }));
  }

  Future<void> _startRealtime() async {
    if (!mounted) return;
    final client = RealtimeClient(
      baseUrl: widget.api.baseUrl,
      tokenProvider: widget.api.realtimeAccessToken,
    );
    _realtime = client;
    _messageSubscription = client.messages.listen(_appendMessage);
    _receiptSubscription = client.receipts.listen(_applyReceipt);
    _deletionSubscription = client.messageDeletions.listen(_applyDeletion);
    _reactionSubscription = client.reactions.listen(_applyReaction);
    _pinSubscription = client.pins.listen(_applyPin);
    _presenceUpdateSubscription = client.presenceUpdates.listen(_applyPresenceUpdate);
    _presenceSnapshotSubscription = client.presenceSnapshots.listen(_applyPresenceSnapshot);
    _connectionSubscription = client.connectionChanges.listen((connected) {
      if (mounted) setState(() => _connected = connected);
      if (connected) _syncAfterReconnect();
    });
    client.connect(_conversationId);
  }

  void _applyPresenceSnapshot(Map<String, dynamic> snapshot) {
    if (snapshot['conversationId'] != _conversationId || !mounted) return;
    final ids = (snapshot['onlineUserIds'] as List? ?? const []).whereType<String>().toSet();
    setState(() {
      _onlineUserIds
        ..clear()
        ..addAll(ids);
      _presenceKnown = true;
    });
  }

  void _applyPresenceUpdate(Map<String, dynamic> update) {
    final userId = update['userId'];
    final status = update['status'];
    if (userId is! String || !mounted) return;
    final participantIds = (widget.conversation['memberships'] as List? ?? const [])
        .whereType<Map>()
        .map((membership) => (membership['user'] as Map?)?['id'])
        .whereType<String>()
        .toSet();
    if (!participantIds.contains(userId)) return;
    setState(() {
      if (status == 'online') {
        _onlineUserIds.add(userId);
      } else if (status == 'offline') {
        _onlineUserIds.remove(userId);
      }
      _presenceKnown = true;
    });
  }

  String get _presenceLabel {
    if (!_connected) return 'Connecting…';
    if (!_presenceKnown) return 'Checking presence…';
    if (_onlineUserIds.isEmpty) return 'Offline';
    return _onlineUserIds.length == 1 ? 'Online' : '${_onlineUserIds.length} online';
  }

  Future<void> _syncAfterReconnect() async {
    unawaited(_refreshPeerIdentityStatuses());
    try {
      final page = await widget.api.messagesPage(_conversationId);
      if (!mounted) return;
      final merged = mergeLatestMessages(_messages, page.messages);
      setState(() {
        _messages
          ..clear()
          ..addAll(merged);
        _hasMoreHistory = page.hasMore;
      });
      await _refreshPinnedMessages();
      await _markIncomingRead(page.messages);
    } catch (_) {}
  }

  void _applyReceipt(Map<String, dynamic> receipt) {
    final messageId = receipt['messageId'];
    final userId = receipt['userId'];
    if (messageId is! String || userId is! String || !mounted) return;
    setState(() {
      final index = _messages.indexWhere((message) => message['id'] == messageId);
      if (index < 0) return;
      final message = Map<String, dynamic>.from(_messages[index]);
      final receipts = (message['receipts'] as List? ?? const [])
          .whereType<Map>().map((item) => Map<String, dynamic>.from(item)).toList();
      final receiptIndex = receipts.indexWhere((item) => item['userId'] == userId);
      if (receiptIndex < 0) {
        receipts.add(Map<String, dynamic>.from(receipt));
      } else {
        receipts[receiptIndex] = {...receipts[receiptIndex], ...receipt};
      }
      message['receipts'] = receipts;
      _messages[index] = message;
    });
  }

  void _applyDeletion(Map<String, dynamic> event) {
    if (event['conversationId'] != _conversationId || event['id'] is! String || !mounted) return;
    // Refresh even when the deleted message is outside the currently loaded page.
    unawaited(_refreshPinnedMessages());
    final index = _messages.indexWhere((message) => message['id'] == event['id']);
    if (index < 0) return;
    setState(() {
      _messages[index] = {..._messages[index], 'deletedAt': event['deletedAt'], 'ciphertext': '', 'content': '', 'pinnedAt': null, 'pinnedById': null};
    });
  }

  void _applyReaction(Map<String, dynamic> event) {
    if (event['conversationId'] != _conversationId || !mounted) return;
    final messageId = event['messageId'], userId = event['userId'], emoji = event['emoji'];
    if (messageId is! String || userId is! String) return;
    final index = _messages.indexWhere((m) => m['id'] == messageId);
    if (index < 0) return;
    final message = Map<String, dynamic>.from(_messages[index]);
    final reactions = (message['reactions'] as List? ?? const []).whereType<Map>().map((m) => Map<String,dynamic>.from(m)).toList();
    reactions.removeWhere((m) => m['userId'] == userId);
    if (event['action'] == 'added' && emoji is String) reactions.add({'userId': userId, 'emoji': emoji});
    message['reactions'] = reactions;
    setState(() => _messages[index] = message);
  }
  void _applyPin(Map<String, dynamic> event) {
    if (event['conversationId'] != _conversationId || !mounted) return;
    // The pinned message may be older than the locally loaded history window.
    unawaited(_refreshPinnedMessages());
    final messageId = event['messageId'];
    if (messageId is! String) return;
    final index = _messages.indexWhere((message) => message['id'] == messageId);
    if (index < 0) return;
    setState(() => _messages[index] = {..._messages[index],
      'pinnedAt': event['pinnedAt'], 'pinnedById': event['pinnedById']});
  }

  Future<void> _refreshPinnedMessages() async {
    if (_loadingPinned) return;
    _loadingPinned = true;
    try {
      final pinned = await widget.api.pinnedMessages(_conversationId);
      if (mounted) setState(() => _pinnedMessages = pinned);
    } catch (_) {
      // Supplementary pinned metadata must not block normal message history.
    } finally {
      _loadingPinned = false;
    }
  }

  void _showPinnedMessages() {
    showModalBottomSheet<void>(context: context, showDragHandle: true,
      builder: (context) => SafeArea(child: Padding(
        padding: const EdgeInsets.fromLTRB(20, 8, 20, 24),
        child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text('Pinned messages', style: Theme.of(context).textTheme.titleLarge),
          const SizedBox(height: 12),
          if (_pinnedMessages.isEmpty) const Text('No pinned messages.'),
          for (final message in _pinnedMessages)
            ListTile(contentPadding: EdgeInsets.zero, leading: const Icon(Icons.push_pin_outlined),
              title: Text(_kindLabel(message['kind'])),
              subtitle: Text('Message · ${message['pinnedAt'] ?? ''}')),
        ]),
      )),
    );
  }

  Future<void> _togglePin(Map<String, dynamic> message) async {
    final id = message['id'];
    if (id is! String || message['deletedAt'] != null) return;
    final pinned = message['pinnedAt'] != null;
    try {
      if (pinned) {
        await widget.api.unpinMessage(conversationId: _conversationId, messageId: id);
      } else {
        await widget.api.pinMessage(conversationId: _conversationId, messageId: id);
      }
      await _refreshPinnedMessages();
      _applyPin({'conversationId': _conversationId, 'messageId': id,
        'pinnedAt': pinned ? null : DateTime.now().toUtc().toIso8601String(),
        'pinnedById': pinned ? null : _currentUserId});
    } catch (error) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('Could not ${pinned ? 'unpin' : 'pin'} message: $error')));
    }
  }

  Future<void> _toggleReaction(Map<String, dynamic> message, String emoji) async {
    final id = message['id'];
    if (id is! String || message['deletedAt'] != null) return;
    Map? mine;
    for (final r in (message['reactions'] as List? ?? const []).whereType<Map>()) {
      if (r['userId'] == _currentUserId) { mine = r; break; }
    }
    try {
      if (mine != null && mine['emoji'] == emoji) {
        await widget.api.removeReaction(conversationId: _conversationId, messageId: id);
        _applyReaction({'conversationId': _conversationId, 'messageId': id, 'userId': _currentUserId, 'action': 'removed'});
      } else {
        await widget.api.setReaction(conversationId: _conversationId, messageId: id, emoji: emoji);
        _applyReaction({'conversationId': _conversationId, 'messageId': id, 'userId': _currentUserId, 'emoji': emoji, 'action': 'added'});
      }
    } catch (error) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('Could not update reaction: $error')));
    }
  }
  Future<void> _deleteMessage(Map<String, dynamic> message) async {
    final messageId = message['id'];
    if (messageId is! String || message['senderId'] != _currentUserId || message['deletedAt'] != null) return;
    final confirmed = await showDialog<bool>(context: context, builder: (context) => AlertDialog(
      title: const Text('Delete message?'),
      content: const Text('This removes the stored message for everyone in this conversation.'),
      actions: [
        TextButton(onPressed: () => Navigator.pop(context, false), child: const Text('Cancel')),
        FilledButton(onPressed: () => Navigator.pop(context, true), child: const Text('Delete for everyone')),
      ],
    ));
    if (confirmed != true || !mounted) return;
    try {
      await widget.api.deleteMessage(conversationId: _conversationId, messageId: messageId);
      _applyDeletion({'id': messageId, 'conversationId': _conversationId, 'deletedAt': DateTime.now().toUtc().toIso8601String()});
    } catch (error) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('Could not delete message: $error')));
    }
  }

  void _appendMessage(Map<String, dynamic> message) {
    if (message['conversationId'] != _conversationId) return;
    if (_messages.any((item) => item['id'] == message['id'])) return;
    if (mounted) setState(() => _messages.add(message));
    unawaited(_markIncomingRead([message]));
  }

  Future<void> _pickAttachment() async {
    if (_pickingAttachment || _sending) return;
    setState(() => _pickingAttachment = true);
    try {
      final result = await FilePicker.platform.pickFiles(
        allowMultiple: false, withData: true, type: FileType.any,
      );
      if (!mounted || result == null || result.files.isEmpty) return;
      final file = result.files.single;
      if (file.bytes == null || file.size < 1 || file.size > 25 * 1024 * 1024 ||
          file.bytes!.length != file.size) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('Choose a readable file up to 25 MiB.')),
        );
        return;
      }
      _selectedAttachment?.bytes?.fillRange(0, _selectedAttachment!.bytes!.length, 0);
      setState(() => _selectedAttachment = file);
    } catch (error) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('Could not select file: $error')),
      );
    } finally {
      if (mounted) setState(() => _pickingAttachment = false);
    }
  }

  Future<void> _downloadAttachment(Map<String, dynamic> message) async {
    try {
      final metadata = jsonDecode(message['content'] as String) as Map<String, dynamic>;
      final attachmentId = metadata['attachmentId'] as String;
      final name = (metadata['name'] as String? ?? 'chat-file')
          .replaceAll(RegExp(r'[/\\\\]'), '_');
      final bytes = await widget.api.downloadAttachmentBytes(
        conversationId: _conversationId, attachmentId: attachmentId,
      );
      final saved = await FilePicker.platform.saveFile(
        dialogTitle: 'Save attachment',
        fileName: name,
        bytes: Uint8List.fromList(bytes),
      );
      if (mounted && saved != null) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('Saved $name')),
        );
      }
    } catch (error) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('Could not download attachment: $error')),
      );
    }
  }

  String _messageText(Map<String, dynamic> message) {
    final content = message['content'] as String? ?? '';
    if (message['kind'] == 'FILE') {
      try {
        final metadata = jsonDecode(content) as Map<String, dynamic>;
        final name = metadata['name'] as String? ?? 'Attachment';
        final caption = metadata['caption'] as String?;
        return caption == null || caption.trim().isEmpty ? name : '$name · $caption';
      } catch (_) { return 'Attachment'; }
    }
    return content;
  }

  void _clearSelectedAttachment() {
    final bytes = _selectedAttachment?.bytes;
    if (bytes != null) bytes.fillRange(0, bytes.length, 0);
    setState(() => _selectedAttachment = null);
  }

  Future<void> _sendMessage() async {
    final content = _draftController.text.trim();
    if (_sending || (content.isEmpty && _selectedAttachment == null) || content.length > 4000) return;
    setState(() => _sending = true);
    try {
      Map<String, dynamic> message;
      final file = _selectedAttachment;
      if (file != null) {
        final bytes = file.bytes!;
        final reservation = await widget.api.createAttachmentUpload(
          conversationId: _conversationId, sizeBytes: bytes.length,
        );
        final headers = (reservation['headers'] as Map).map(
          (key, value) => MapEntry(key.toString(), value.toString()),
        );
        await widget.api.putAttachmentBytes(
          uploadUrl: reservation['uploadUrl'] as String,
          headers: headers,
          bytes: bytes,
        );
        final attachmentId = reservation['attachmentId'] as String;
        await widget.api.completeAttachmentUpload(
          conversationId: _conversationId, attachmentId: attachmentId,
        );
        final metadata = jsonEncode({
          'attachmentId': attachmentId,
          'name': file.name.length > 255 ? file.name.substring(0, 255) : file.name,
          'sizeBytes': file.size,
          'caption': content,
        });
        message = await widget.api.sendMessage(
          conversationId: _conversationId, content: metadata, kind: 'FILE',
        );
      } else {
        message = await widget.api.sendMessage(
          conversationId: _conversationId, content: content,
        );
      }
      if (!mounted) return;
      _appendMessage(message);
      _draftController.clear();
      final uploadedBytes = file?.bytes;
      if (uploadedBytes != null) uploadedBytes.fillRange(0, uploadedBytes.length, 0);
      _selectedAttachment = null;
      await _enqueueDraftWrite('');
      if (mounted) setState(() => _draftError = null);
    } catch (error) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('Message could not be sent: $error')),
      );
    } finally {
      if (mounted) setState(() => _sending = false);
    }
  }

  Future<void> _loadOlder() async {
    if (_loadingMore || _messages.isEmpty) return;
    final cursor = _messages.first['id'] as String?;
    if (cursor == null) return;
    setState(() => _loadingMore = true);
    try {
      final page = await widget.api.messagesPage(_conversationId, before: cursor);
      if (mounted) setState(() {
        final known = _messages.map((m) => m['id']).toSet();
        _messages.insertAll(0, page.messages.reversed.where((m) => !known.contains(m['id'])));
        _hasMoreHistory = page.hasMore;
      });
      await _markIncomingRead(page.messages);
    } catch (error) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('Could not load older messages: $error')));
    } finally {
      if (mounted) setState(() => _loadingMore = false);
    }
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _selectedAttachment?.bytes?.fillRange(0, _selectedAttachment!.bytes!.length, 0);
    _messageSubscription?.cancel();
    _receiptSubscription?.cancel();
    _deletionSubscription?.cancel();
    _reactionSubscription?.cancel();
    _pinSubscription?.cancel();
    _connectionSubscription?.cancel();
    _presenceUpdateSubscription?.cancel();
    _presenceSnapshotSubscription?.cancel();
    _realtime?.dispose();
    _draftSaveTimer?.cancel();
    if (_draftLoaded) {
      // Persist the latest edit immediately when the page is closed rather
      // than losing edits made inside the debounce window.
      _enqueueDraftWrite(_draftController.text).catchError((Object _) {});
    }
    _draftController.dispose();
    super.dispose();
  }

  String _kindLabel(dynamic kind) {
    switch (kind) {
      case 'IMAGE': return 'Image attachment';
      case 'VIDEO': return 'Video attachment';
      case 'AUDIO': return 'Audio attachment';
      case 'FILE': return 'File attachment';
      default: return 'Message';
    }
  }

  String? get _directPeerUsername {
    if (widget.conversation['type'] != 'DIRECT') return null;
    final memberships = (widget.conversation['memberships'] as List? ?? const [])
        .whereType<Map>();
    for (final membership in memberships) {
      final user = membership['user'];
      if (user is Map && user['id'] != _currentUserId && user['username'] is String) {
        return user['username'] as String;
      }
    }
    return null;
  }

  bool _peerBlocked = false;
  bool _blockStateLoaded = false;
  bool _blockActionBusy = false;

  String? get _directPeerUserId {
    if (widget.conversation['type'] != 'DIRECT') return null;
    for (final membership in (widget.conversation['memberships'] as List? ?? const []).whereType<Map>()) {
      final user = membership['user'];
      if (user is Map && user['id'] is String && user['id'] != _currentUserId) {
        return user['id'] as String;
      }
    }
    return null;
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) {
      unawaited(_refreshPeerIdentityStatuses());
    }
  }

  Future<void> _refreshPeerIdentityStatuses() async {
    final username = _directPeerUsername;
    final peerId = _directPeerUserId;
    if (username == null || peerId == null || _currentUserId == null) {
      if (mounted) setState(() {
        _peerIdentityStatuses = [];
        _revokedPeerDevices = [];
        _peerIdentityError = null;
      });
      return;
    }
    if (_peerIdentityLoading) {
      _peerIdentityRefreshQueued = true;
      return;
    }
    if (!mounted) return;
    setState(() {
      _peerIdentityLoading = true;
      _peerIdentityError = null;
    });
    try {
      final roster = await widget.api.keyBundleRoster(username);
      final rawBundles = roster['devices'];
      final rawRevoked = roster['revokedDevices'];
      final rawRosterVersion = roster['deviceRosterVersion'];
      if (rawRosterVersion is! int || rawRosterVersion < 0) {
        throw const FormatException('The server did not provide a valid device-roster revision.');
      }
      final rosterVersion = rawRosterVersion;
      final rosterObservation = await _peerIdentityStore.observeRosterVersion(
        accountId: _currentUserId!, peerUserId: peerId, version: rosterVersion);
      final bundles = rawBundles is List
          ? rawBundles.whereType<Map<String, dynamic>>().toList()
          : <Map<String, dynamic>>[];
      final revoked = rawRevoked is List
          ? rawRevoked.whereType<Map<String, dynamic>>().toList()
          : <Map<String, dynamic>>[];
      final statuses = <_PeerDeviceIdentityStatus>[];
      for (final bundle in bundles) {
        final deviceId = bundle['id'];
        final identityKey = bundle['identityKey'];
        if (deviceId is! String || identityKey is! String) continue;
        final observation = await _peerIdentityStore.observe(
          accountId: _currentUserId!,
          peerUserId: peerId,
          peerDeviceId: deviceId,
          identityKeyBase64: identityKey,
        );
        statuses.add(_PeerDeviceIdentityStatus(
          deviceId: deviceId,
          label: bundle['deviceLabel'] is String ? bundle['deviceLabel'] as String : 'Device',
          observation: observation,
        ));
      }
      if (mounted) setState(() {
        _peerIdentityStatuses = statuses;
        _revokedPeerDevices = revoked;
        _peerRosterChanged = rosterObservation.changed;
        _peerRosterRollbackDetected = rosterObservation.rollbackDetected;
        _peerRosterVersion = rosterObservation.highestVersion;
        _peerIdentityError = null;
      });
    } catch (error) {
      if (mounted) setState(() => _peerIdentityError = 'Could not check peer identity: $error');
    } finally {
      if (mounted) {
        setState(() => _peerIdentityLoading = false);
        if (_peerIdentityRefreshQueued) {
          _peerIdentityRefreshQueued = false;
          unawaited(_refreshPeerIdentityStatuses());
        }
      }
    }
  }

  Future<void> _acknowledgePeerRoster() async {
    final peerId = _directPeerUserId;
    final accountId = _currentUserId;
    final version = _peerRosterVersion;
    if (peerId == null || accountId == null || version == null) return;
    try {
      await _peerIdentityStore.acknowledgeRosterVersion(
        accountId: accountId, peerUserId: peerId, expectedVersion: version);
      if (mounted) setState(() => _peerRosterChanged = false);
    } catch (error) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('Could not acknowledge device roster: $error')));
    }
  }

  Future<void> _confirmPeerIdentity(_PeerDeviceIdentityStatus status) async {
    final username = _directPeerUsername;
    final peerId = _directPeerUserId;
    final accountId = _currentUserId;
    if (username == null || peerId == null || accountId == null) return;
    final fingerprint = status.observation.fingerprint;
    final accepted = await showDialog<bool>(
      context: context,
      builder: (dialogContext) => AlertDialog(
        title: const Text('Verify device identity'),
        content: SelectableText(
          'Compare this complete fingerprint with $username using a separate trusted channel (for example, in person or a voice/video call). Do not approve it based only on information in this chat.\\n\\n$fingerprint',
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(dialogContext, false),
            child: const Text('Cancel')),
          FilledButton(onPressed: () => Navigator.pop(dialogContext, true),
            child: const Text('I compared and verified')),
        ],
      ),
    );
    if (accepted != true || !mounted) return;
    try {
      await _peerIdentityStore.confirmVerified(
        accountId: accountId,
        peerUserId: peerId,
        peerDeviceId: status.deviceId,
        expectedFingerprint: fingerprint,
      );
      await _refreshPeerIdentityStatuses();
    } catch (error) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('Identity verification was not saved: $error')));
      await _refreshPeerIdentityStatuses();
    }
  }

  Future<void> _loadPeerBlockState() async {
    final username = _directPeerUsername;
    if (username == null) return;
    try {
      final blocked = await widget.api.blockedUsers();
      if (!mounted) return;
      setState(() {
        _peerBlocked = blocked.any((entry) => entry['username'] == username);
        _blockStateLoaded = true;
      });
    } catch (_) {
      if (mounted) setState(() => _blockStateLoaded = true);
    }
  }

  Future<void> _togglePeerBlock() async {
    final username = _directPeerUsername;
    if (username == null || _blockActionBusy) return;
    if (!_peerBlocked) {
      final confirmed = await showDialog<bool>(
        context: context,
        builder: (dialogContext) => AlertDialog(
          title: Text('Block @$username?'),
          content: const Text(
            'You will no longer be able to exchange direct messages. They will be hidden from your people search. Existing conversation history and shared group memberships will remain.',
          ),
          actions: [
            TextButton(onPressed: () => Navigator.pop(dialogContext, false),
              child: const Text('Cancel')),
            FilledButton(onPressed: () => Navigator.pop(dialogContext, true),
              child: const Text('Block user')),
          ],
        ),
      );
      if (confirmed != true || !mounted) return;
    }
    setState(() => _blockActionBusy = true);
    try {
      if (_peerBlocked) {
        await widget.api.unblockUser(username);
      } else {
        await widget.api.blockUser(username);
      }
      if (!mounted) return;
      setState(() => _peerBlocked = !_peerBlocked);
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(
        content: Text(_peerBlocked ? '@$username has been blocked.' : 'Block removed for @$username.'),
      ));
    } on ChatApiException catch (error) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(error.message)));
    } finally {
      if (mounted) setState(() => _blockActionBusy = false);
    }
  }

  String _receiptLabel(Map<String, dynamic> message) {
    final memberships = widget.conversation['memberships'] as List? ?? const [];
    return MessageReceiptStatus.label(
      message: message,
      recipientIds: memberships.whereType<Map>()
        .map((membership) => (membership['user'] as Map?)?['id'])
        .whereType<String>().toSet(),
      isGroup: widget.conversation['type'] == 'GROUP',
    );
  }

  @override
  Widget build(BuildContext context) {
    final title = widget.conversation['title'] as String? ?? 'Conversation';
    final theme = Theme.of(context);
    return Scaffold(
      appBar: AppBar(
        title: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text(title, maxLines: 1, overflow: TextOverflow.ellipsis,
            style: const TextStyle(fontWeight: FontWeight.w700)),
          Text(_presenceLabel,
            style: theme.textTheme.labelSmall?.copyWith(
              color: _connected ? Colors.green : theme.colorScheme.onSurfaceVariant)),
        ]),
        actions: [
        if (_directPeerUsername != null && _blockStateLoaded)
          IconButton(
            tooltip: _peerBlocked ? 'Unblock user' : 'Block user',
            onPressed: _blockActionBusy ? null : _togglePeerBlock,
            icon: _blockActionBusy
                ? const SizedBox(width: 18, height: 18,
                    child: CircularProgressIndicator(strokeWidth: 2))
                : Icon(_peerBlocked ? Icons.person_add_alt_1_outlined
                    : Icons.person_off_outlined),
          ),
        ],
      ),
      body: Column(children: [
        if (_peerBlocked && _directPeerUsername != null)
          Material(
            color: theme.colorScheme.errorContainer,
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
              child: Row(children: [
                Icon(Icons.block_rounded, color: theme.colorScheme.onErrorContainer),
                const SizedBox(width: 10),
                Expanded(child: Text(
                  'You blocked @${_directPeerUsername}. Direct messaging is disabled until you unblock them.',
                  style: theme.textTheme.bodySmall?.copyWith(
                    color: theme.colorScheme.onErrorContainer),
                )),
                TextButton(onPressed: _blockActionBusy ? null : _togglePeerBlock,
                  child: const Text('Unblock')),
              ]),
            ),
          ),
        if (_pinnedMessages.isNotEmpty)
          Material(color: theme.colorScheme.tertiaryContainer,
            child: InkWell(onTap: _showPinnedMessages,
              child: Padding(padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
                child: Row(children: [
                  Icon(Icons.push_pin_outlined, size: 18, color: theme.colorScheme.onTertiaryContainer),
                  const SizedBox(width: 8),
                  Expanded(child: Text('${_pinnedMessages.length} pinned message${_pinnedMessages.length == 1 ? '' : 's'}',
                    style: theme.textTheme.labelLarge?.copyWith(color: theme.colorScheme.onTertiaryContainer))),
                  Icon(Icons.chevron_right, color: theme.colorScheme.onTertiaryContainer),
                ]),
              ),
            ),
          ),
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 8, 16, 4),
          child: Text('Messages are stored on the server and are not end-to-end encrypted.',
            style: theme.textTheme.labelSmall?.copyWith(color: theme.colorScheme.onSurfaceVariant)),
        ),
        Expanded(child: FutureBuilder<List<Map<String, dynamic>>>(
          future: _history,
          builder: (context, snapshot) {
            if (snapshot.connectionState != ConnectionState.done && _messages.isEmpty) {
              return const Center(child: CircularProgressIndicator());
            }
            if (snapshot.hasError && _messages.isEmpty) {
              return Center(child: Column(mainAxisSize: MainAxisSize.min, children: [
                const Icon(Icons.cloud_off_outlined, size: 36),
                const SizedBox(height: 8),
                Text(_error ?? 'Could not load messages'),
                TextButton(onPressed: () => setState(() { _history = _loadHistory(); }),
                  child: const Text('Retry')),
              ]));
            }
            if (_messages.isEmpty) return const Center(child: Text('No messages yet.'));
            return ListView.builder(
              padding: const EdgeInsets.all(16),
              itemCount: _messages.length + (_hasMoreHistory ? 1 : 0),
              itemBuilder: (context, index) {
                if (_hasMoreHistory && index == 0) return Center(child: Padding(
                  padding: const EdgeInsets.only(bottom: 12),
                  child: TextButton(onPressed: _loadingMore ? null : _loadOlder,
                    child: Text(_loadingMore ? 'Loading…' : 'Load older messages'))));
                final message = _messages[index - (_hasMoreHistory ? 1 : 0)];
                final ownMessage = message['senderId'] == _currentUserId;
                final created = DateTime.tryParse(message['createdAt']?.toString() ?? '');
                final local = created?.toLocal();
                final time = local == null ? '' :
                  '${local.hour.toString().padLeft(2, '0')}:${local.minute.toString().padLeft(2, '0')}';
                return Align(alignment: ownMessage ? Alignment.centerRight : Alignment.centerLeft,
                  child: Container(
                    constraints: const BoxConstraints(maxWidth: 320),
                    margin: const EdgeInsets.only(bottom: 10),
                    padding: const EdgeInsets.all(14),
                    decoration: BoxDecoration(
                      color: ownMessage ? theme.colorScheme.primaryContainer : theme.colorScheme.surfaceContainerHighest,
                      borderRadius: BorderRadius.circular(16)),
                    child: Row(mainAxisSize: MainAxisSize.min, children: [
                      const Icon(Icons.lock_outline_rounded, size: 18),
                      const SizedBox(width: 10),
                      Flexible(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                        Text(message['deletedAt'] != null ? 'Message deleted' : _kindLabel(message['kind']),
                          style: const TextStyle(fontWeight: FontWeight.w600)),
                        if (message['deletedAt'] == null) Text('${_messageText(message)} · $time',
                          style: theme.textTheme.labelSmall),
                        if (message['pinnedAt'] != null) Row(mainAxisSize: MainAxisSize.min, children: [
                          Icon(Icons.push_pin, size: 13, color: theme.colorScheme.primary),
                          const SizedBox(width: 4), Text('Pinned', style: theme.textTheme.labelSmall),
                        ]),
                        if (ownMessage && message['deletedAt'] == null) Text(_receiptLabel(message),
                          style: theme.textTheme.labelSmall?.copyWith(color: theme.colorScheme.primary)),
                        if (message['deletedAt'] == null && (message['reactions'] as List? ?? const []).isNotEmpty)
                          Wrap(spacing: 4, children: (() {
                            final counts = <String,int>{};
                            for (final r in (message['reactions'] as List).whereType<Map>()) {
                              final e = r['emoji']; if (e is String) counts[e] = (counts[e] ?? 0) + 1;
                            }
                            return counts.entries.map((e) => ActionChip(
                              visualDensity: VisualDensity.compact,
                              label: Text('${e.key} ${e.value}'),
                              onPressed: () => _toggleReaction(message, e.key),
                            )).toList();
                          })()),
                      ])),
                      if (message['deletedAt'] == null) PopupMenuButton<String>(
                        tooltip: 'Message actions',
                        onSelected: (action) {
                          if (action == 'delete') _deleteMessage(message);
                          else if (action.startsWith('react:')) _toggleReaction(message, action.substring(6));
                          else if (action == 'pin') _togglePin(message);
                          else if (action == 'download') _downloadAttachment(message);
                        },
                        itemBuilder: (context) => [
                          if (message['kind'] == 'FILE')
                            const PopupMenuItem(value: 'download', child: Text('Download file')),
                          for (final emoji in _reactionEmojis) PopupMenuItem(value: 'react:$emoji', child: Text('React $emoji')),
                          PopupMenuItem(value: 'pin', child: Text(message['pinnedAt'] == null ? 'Pin message' : 'Unpin message')),
                          if (ownMessage) const PopupMenuItem(value: 'delete', child: Text('Delete for everyone')),
                        ],
                        icon: const Icon(Icons.more_vert, size: 18),
                      ),
                    ]),
                  ));
              },
            );
          },
        )),
        SafeArea(top: false, child: Container(
          width: double.infinity,
          padding: const EdgeInsets.fromLTRB(16, 10, 16, 12),
          decoration: BoxDecoration(color: theme.colorScheme.surface,
            border: Border(top: BorderSide(color: theme.dividerColor))),
          child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            Row(children: [
              const Icon(Icons.chat_bubble_outline_rounded, size: 16),
              const SizedBox(width: 6),
              Expanded(child: Text('Chat message',
                style: theme.textTheme.labelMedium)),
              TextButton(
                onPressed: !_draftLoaded || _draftBusy || _draftController.text.isEmpty ? null : _clearDraft,
                child: const Text('Clear')),
              FilledButton.tonal(
                onPressed: !_draftLoaded || _draftBusy ? null : _saveDraft,
                child: _draftBusy
                  ? const SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2))
                  : const Text('Save draft'),
              ),
            ]),
            if (_selectedAttachment != null) Padding(
              padding: const EdgeInsets.only(bottom: 8),
              child: Row(children: [
                const Icon(Icons.attach_file_rounded, size: 18),
                const SizedBox(width: 8),
                Expanded(child: Text(_selectedAttachment!.name,
                  maxLines: 1, overflow: TextOverflow.ellipsis)),
                IconButton(
                  tooltip: 'Remove file',
                  onPressed: _sending ? null : _clearSelectedAttachment,
                  icon: const Icon(Icons.close_rounded),
                ),
              ]),
            ),
            const SizedBox(height: 6),
            TextField(
              controller: _draftController,
              enabled: _draftLoaded && !_draftBusy,
              minLines: 1,
              maxLines: 3,
              maxLength: 4000,
              decoration: InputDecoration(
                hintText: _draftLoaded ? 'Message…' : 'Loading…',
                counterText: '',
                isDense: true,
                contentPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
              ),
            ),
            if (_draftError != null) Padding(
              padding: const EdgeInsets.only(top: 4),
              child: Text(_draftError!, style: theme.textTheme.bodySmall?.copyWith(color: theme.colorScheme.error))),
            Row(children: [
              IconButton(
                tooltip: 'Attach file',
                onPressed: _pickingAttachment || _sending ? null : _pickAttachment,
                icon: _pickingAttachment
                    ? const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2))
                    : const Icon(Icons.attach_file_rounded),
              ),
              const Spacer(),
              FilledButton.icon(
                onPressed: !_draftLoaded || _sending || (_draftController.text.trim().isEmpty && _selectedAttachment == null)
                    ? null : _sendMessage,
                icon: _sending
                    ? const SizedBox(width: 16, height: 16,
                        child: CircularProgressIndicator(strokeWidth: 2))
                    : const Icon(Icons.send_rounded),
                label: Text(_sending ? 'Sending…' : 'Send'),
              ),
            ]),
          ]),
        )),
      ]),
    );
  }
}
