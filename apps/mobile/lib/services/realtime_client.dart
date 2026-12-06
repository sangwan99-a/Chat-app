import 'dart:async';
import 'package:socket_io_client/socket_io_client.dart' as IO;

class RealtimeClient {
  RealtimeClient({required this.baseUrl, required this.token});
  final String baseUrl;
  final String token;
  IO.Socket? _socket;
  final _messages = StreamController<Map<String, dynamic>>.broadcast();
  final _receipts = StreamController<Map<String, dynamic>>.broadcast();
  final _messageDeletions = StreamController<Map<String, dynamic>>.broadcast();
  final _reactions = StreamController<Map<String, dynamic>>.broadcast();
  final _pins = StreamController<Map<String, dynamic>>.broadcast();
  final _connection = StreamController<bool>.broadcast();
  final _presenceUpdates = StreamController<Map<String, dynamic>>.broadcast();
  final _presenceSnapshots = StreamController<Map<String, dynamic>>.broadcast();
  Stream<Map<String, dynamic>> get messages => _messages.stream;
  Stream<Map<String, dynamic>> get receipts => _receipts.stream;
  Stream<Map<String, dynamic>> get messageDeletions => _messageDeletions.stream;
  Stream<Map<String, dynamic>> get reactions => _reactions.stream;
  Stream<Map<String, dynamic>> get pins => _pins.stream;
  Stream<bool> get connectionChanges => _connection.stream;
  Stream<Map<String, dynamic>> get presenceUpdates => _presenceUpdates.stream;
  Stream<Map<String, dynamic>> get presenceSnapshots => _presenceSnapshots.stream;

  void connect(String conversationId) {
    final apiUri = Uri.parse(baseUrl);
    final origin = apiUri.origin;
    final socket = IO.io('$origin/realtime', IO.OptionBuilder()
      .setTransports(['websocket'])
      .setAuth({'token': token})
      .enableReconnection()
      .enableForceNew()
      .build());
    _socket = socket;
    socket.onConnect((_) {
      _connection.add(true);
      socket.emit('conversation:join', {'conversationId': conversationId});
    });
    socket.onDisconnect((_) => _connection.add(false));
    socket.onConnectError((_) => _connection.add(false));
    socket.on('message:new', (data) {
      if (data is Map) _messages.add(Map<String, dynamic>.from(data));
    });
    socket.on('message:deleted', (data) {
      if (data is Map) _messageDeletions.add(Map<String, dynamic>.from(data));
    });
    socket.on('message:reaction', (data) {
      if (data is Map) _reactions.add(Map<String, dynamic>.from(data));
    });
    socket.on('message:pinned', (data) {
      if (data is Map) _pins.add(Map<String, dynamic>.from(data));
    });
    socket.on('message:receipt', (data) {
      if (data is Map) _receipts.add(Map<String, dynamic>.from(data));
    });
    socket.on('presence:update', (data) {
      if (data is Map) _presenceUpdates.add(Map<String, dynamic>.from(data));
    });
    socket.on('presence:snapshot', (data) {
      if (data is Map) _presenceSnapshots.add(Map<String, dynamic>.from(data));
    });
  }

  void dispose() {
    _socket?.dispose();
    _socket = null;
    _messages.close();
    _receipts.close();
    _messageDeletions.close();
    _reactions.close();
    _pins.close();
    _connection.close();
    _presenceUpdates.close();
    _presenceSnapshots.close();
  }
}
