import 'dart:async';
import 'package:socket_io_client/socket_io_client.dart' as IO;

class RealtimeClient {
  RealtimeClient({required this.baseUrl, required this.token});
  final String baseUrl;
  final String token;
  IO.Socket? _socket;
  final _messages = StreamController<Map<String, dynamic>>.broadcast();
  final _receipts = StreamController<Map<String, dynamic>>.broadcast();
  final _connection = StreamController<bool>.broadcast();
  Stream<Map<String, dynamic>> get messages => _messages.stream;
  Stream<Map<String, dynamic>> get receipts => _receipts.stream;
  Stream<bool> get connectionChanges => _connection.stream;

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
    socket.on('message:receipt', (data) {
      if (data is Map) _receipts.add(Map<String, dynamic>.from(data));
    });
  }

  void dispose() {
    _socket?.dispose();
    _socket = null;
    _messages.close();
    _receipts.close();
    _connection.close();
  }
}
