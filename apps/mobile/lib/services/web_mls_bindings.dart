import 'dart:js_interop';
import 'dart:typed_data';

@JS('ChatMlsBridge.initialize')
external JSPromise<JSAny?> _initializeBridge();

@JS('ChatMlsBridge.createSession')
external _WasmSession _createSession(JSUint8Array identity);

@JS()
@staticInterop
class _WasmSession {}

extension _WasmSessionApi on _WasmSession {
  external JSUint8Array keyPackage();
  external void createGroup();
  external JSUint8Array addMember(JSUint8Array keyPackage);
  external JSUint8Array pendingCommit();
  external void mergePendingCommit();
  external JSUint8Array exportRatchetTree();
  external void joinWelcome(JSUint8Array welcome, JSUint8Array ratchetTree);
  external JSUint8Array encrypt(JSUint8Array plaintext);
  external JSUint8Array decrypt(JSUint8Array ciphertext);
  external void close();
}

/// WebAssembly-backed implementation of the same shared MLS runtime API.
/// The browser package must be generated and loaded by web/mls_bridge.js.
class MlsBindings {
  MlsBindings._();

  static Future<MlsBindings> open() async {
    await _initializeBridge().toDart;
    return MlsBindings._();
  }

  MlsSession createSession(Uint8List identity) {
    if (identity.isEmpty || identity.length > 255) {
      throw ArgumentError('MLS identity must contain 1 to 255 bytes.');
    }
    return MlsSession._(_createSession(identity.toJS));
  }
}

class MlsSession {
  MlsSession._(this._session);
  final _WasmSession _session;
  bool _closed = false;

  void _ensureOpen() {
    if (_closed) throw StateError('MLS session is closed.');
  }

  Uint8List keyPackage() {
    _ensureOpen();
    return _session.keyPackage().toDart;
  }

  void createGroup() {
    _ensureOpen();
    _session.createGroup();
  }

  ({Uint8List welcome, Uint8List commit}) addMember(Uint8List keyPackage) {
    _ensureOpen();
    final welcome = _session.addMember(keyPackage.toJS).toDart;
    final commit = _session.pendingCommit().toDart;
    return (welcome: welcome, commit: commit);
  }

  void mergePendingCommit() {
    _ensureOpen();
    _session.mergePendingCommit();
  }

  Uint8List exportRatchetTree() {
    _ensureOpen();
    return _session.exportRatchetTree().toDart;
  }

  void joinWelcome(Uint8List welcome, Uint8List ratchetTree) {
    _ensureOpen();
    _session.joinWelcome(welcome.toJS, ratchetTree.toJS);
  }

  Uint8List encrypt(Uint8List plaintext) {
    _ensureOpen();
    return _session.encrypt(plaintext.toJS).toDart;
  }

  Uint8List decrypt(Uint8List ciphertext) {
    _ensureOpen();
    return _session.decrypt(ciphertext.toJS).toDart;
  }

  /// Releases the Dart reference. wasm-bindgen owns the underlying JS object;
  /// it becomes collectible when no JavaScript references remain.
  void close() {
    if (_closed) return;
    _closed = true;
    _session.close();
  }
}
