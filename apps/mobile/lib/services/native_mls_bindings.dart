import 'dart:ffi';
import 'dart:io';
import 'dart:typed_data';
import 'package:ffi/ffi.dart';

final class _NativeBuffer extends Struct {
  external Pointer<Uint8> ptr;
  @IntPtr()
  external int len;
  @IntPtr()
  external int capacity;
}

final class _NativeBufferPair extends Struct {
  external _NativeBuffer first;
  external _NativeBuffer second;
}

typedef _VersionN = Uint32 Function();
typedef _VersionD = int Function();
typedef _SuiteN = Uint16 Function();
typedef _SuiteD = int Function();
typedef _NewN = Pointer<Void> Function(Pointer<Uint8>, IntPtr);
typedef _NewD = Pointer<Void> Function(Pointer<Uint8>, int);
typedef _FreeSessionN = Void Function(Pointer<Void>);
typedef _FreeSessionD = void Function(Pointer<Void>);
typedef _FreeBufferN = Void Function(Pointer<_NativeBuffer>);
typedef _FreeBufferD = void Function(Pointer<_NativeBuffer>);
typedef _FreePairN = Void Function(Pointer<_NativeBufferPair>);
typedef _FreePairD = void Function(Pointer<_NativeBufferPair>);
typedef _UnaryN = Int32 Function(Pointer<Void>);
typedef _UnaryD = int Function(Pointer<Void>);
typedef _OutputN = Int32 Function(Pointer<Void>, Pointer<_NativeBuffer>);
typedef _OutputD = int Function(Pointer<Void>, Pointer<_NativeBuffer>);
typedef _InputOutputN = Int32 Function(Pointer<Void>, Pointer<Uint8>, IntPtr, Pointer<_NativeBuffer>);
typedef _InputOutputD = int Function(Pointer<Void>, Pointer<Uint8>, int, Pointer<_NativeBuffer>);
typedef _PairN = Int32 Function(Pointer<Void>, Pointer<Uint8>, IntPtr, Pointer<_NativeBufferPair>);
typedef _PairD = int Function(Pointer<Void>, Pointer<Uint8>, int, Pointer<_NativeBufferPair>);
typedef _JoinN = Int32 Function(Pointer<Void>, Pointer<Uint8>, IntPtr, Pointer<Uint8>, IntPtr);
typedef _JoinD = int Function(Pointer<Void>, Pointer<Uint8>, int, Pointer<Uint8>, int);

/// Dart FFI binding to the shared OpenMLS C ABI. This is for native targets;
/// Web uses the separate wasm-bindgen build. The Rust library must be bundled
/// by the platform runner before this binding can be opened.
class MlsBindings {
  static void _releaseInput(Pointer<Uint8> input, int length) {
    if (input == nullptr) return;
    // Clear caller plaintext/key bytes from the temporary native allocation.
    input.asTypedList(length).fillRange(0, length, 0);
    calloc.free(input);
  }

  MlsBindings._(DynamicLibrary lib)
      : _version = lib.lookupFunction<_VersionN, _VersionD>('chat_mls_abi_version'),
        _suite = lib.lookupFunction<_SuiteN, _SuiteD>('chat_mls_ciphersuite_id'),
        _new = lib.lookupFunction<_NewN, _NewD>('chat_mls_session_new'),
        _freeSession = lib.lookupFunction<_FreeSessionN, _FreeSessionD>('chat_mls_session_free'),
        _freeBuffer = lib.lookupFunction<_FreeBufferN, _FreeBufferD>('chat_mls_buffer_free'),
        _freePair = lib.lookupFunction<_FreePairN, _FreePairD>('chat_mls_buffer_pair_free'),
        _keyPackage = lib.lookupFunction<_OutputN, _OutputD>('chat_mls_session_key_package'),
        _createGroup = lib.lookupFunction<_UnaryN, _UnaryD>('chat_mls_session_create_group'),
        _addMember = lib.lookupFunction<_PairN, _PairD>('chat_mls_session_add_member'),
        _merge = lib.lookupFunction<_UnaryN, _UnaryD>('chat_mls_session_merge_pending_commit'),
        _join = lib.lookupFunction<_JoinN, _JoinD>('chat_mls_session_join_welcome'),
        _tree = lib.lookupFunction<_OutputN, _OutputD>('chat_mls_session_export_ratchet_tree'),
        _encrypt = lib.lookupFunction<_InputOutputN, _InputOutputD>('chat_mls_session_encrypt'),
        _decrypt = lib.lookupFunction<_InputOutputN, _InputOutputD>('chat_mls_session_decrypt');

  final _VersionD _version;
  final _SuiteD _suite;
  final _NewD _new;
  final _FreeSessionD _freeSession;
  final _FreeBufferD _freeBuffer;
  final _FreePairD _freePair;
  final _OutputD _keyPackage, _tree;
  final _UnaryD _createGroup, _merge;
  final _PairD _addMember;
  final _JoinD _join;
  final _InputOutputD _encrypt, _decrypt;

  static Future<MlsBindings> open() async {
    final lib = Platform.isAndroid || Platform.isLinux
        ? DynamicLibrary.open('libchat_mls.so')
        : Platform.isWindows
            ? DynamicLibrary.open('chat_mls.dll')
            : Platform.isMacOS
                ? DynamicLibrary.open('libchat_mls.dylib')
                : Platform.isIOS
                    ? DynamicLibrary.process()
                    : throw UnsupportedError('Native MLS is unavailable on this platform.');
    final result = MlsBindings._(lib);
    if (result._version() != 1 || result._suite() != 0x0001) {
      throw StateError('The native MLS library has an incompatible ABI or ciphersuite.');
    }
    return result;
  }

  MlsSession createSession(Uint8List identity) {
    if (identity.isEmpty || identity.length > 255) {
      throw ArgumentError('MLS identity must contain 1 to 255 bytes.');
    }
    final input = calloc<Uint8>(identity.length);
    try {
      input.asTypedList(identity.length).setAll(0, identity);
      final handle = _new(input, identity.length);
      if (handle == nullptr) throw StateError('OpenMLS identity creation failed.');
      return MlsSession._(this, handle);
    } finally {
      _releaseInput(input, identity.length);
    }
  }
}

class MlsSession {
  MlsSession._(this._api, this._handle);
  final MlsBindings _api;
  final Pointer<Void> _handle;
  bool _closed = false;

  void _ensureOpen() {
    if (_closed) throw StateError('MLS session is closed.');
  }

  void _check(int status) {
    if (status != 0) throw StateError('OpenMLS operation failed (status $status).');
  }

  Pointer<Uint8> _input(Uint8List bytes, {int maxBytes = 256 * 1024}) {
    if (bytes.isEmpty || bytes.length > maxBytes) {
      throw ArgumentError('MLS input exceeds its permitted byte limit.');
    }
    final ptr = calloc<Uint8>(bytes.length);
    ptr.asTypedList(bytes.length).setAll(0, bytes);
    return ptr;
  }

  Uint8List _copy(_NativeBuffer value, {int maxBytes = 256 * 1024}) {
    if (value.ptr == nullptr || value.len <= 0 || value.len > maxBytes) {
      throw StateError('OpenMLS returned an invalid output buffer.');
    }
    return Uint8List.fromList(value.ptr.asTypedList(value.len));
  }

  Uint8List _output(_OutputD operation, {int maxBytes = 256 * 1024}) {
    _ensureOpen();
    final out = calloc<_NativeBuffer>();
    try {
      _check(operation(_handle, out));
      return _copy(out.ref, maxBytes: maxBytes);
    } finally {
      if (out.ref.ptr != nullptr) _api._freeBuffer(out);
      calloc.free(out);
    }
  }

  Uint8List keyPackage() => _output(_api._keyPackage);
  Uint8List exportRatchetTree() => _output(_api._tree, maxBytes: 16 * 1024 * 1024);

  void createGroup() {
    _ensureOpen();
    _check(_api._createGroup(_handle));
  }

  ({Uint8List welcome, Uint8List commit}) addMember(Uint8List keyPackage) {
    _ensureOpen();
    final input = _input(keyPackage);
    final out = calloc<_NativeBufferPair>();
    try {
      _check(_api._addMember(_handle, input, keyPackage.length, out));
      return (welcome: _copy(out.ref.first), commit: _copy(out.ref.second));
    } finally {
      if (out.ref.first.ptr != nullptr || out.ref.second.ptr != nullptr) _api._freePair(out);
      calloc.free(out);
      MlsBindings._releaseInput(input, keyPackage.length);
    }
  }

  void mergePendingCommit() {
    _ensureOpen();
    _check(_api._merge(_handle));
  }

  void joinWelcome(Uint8List welcome, Uint8List ratchetTree) {
    _ensureOpen();
    final w = _input(welcome);
    try {
      final t = _input(ratchetTree, maxBytes: 16 * 1024 * 1024);
      try {
        _check(_api._join(_handle, w, welcome.length, t, ratchetTree.length));
      } finally {
        MlsBindings._releaseInput(t, ratchetTree.length);
      }
    } finally {
      MlsBindings._releaseInput(w, welcome.length);
    }
  }

  Uint8List encrypt(Uint8List plaintext) => _transform(plaintext, _api._encrypt);
  Uint8List decrypt(Uint8List ciphertext) => _transform(ciphertext, _api._decrypt);

  Uint8List _transform(Uint8List inputBytes, _InputOutputD operation) {
    _ensureOpen();
    final input = _input(inputBytes);
    final out = calloc<_NativeBuffer>();
    try {
      _check(operation(_handle, input, inputBytes.length, out));
      return _copy(out.ref);
    } finally {
      if (out.ref.ptr != nullptr) _api._freeBuffer(out);
      calloc.free(out);
      MlsBindings._releaseInput(input, inputBytes.length);
    }
  }

  void close() {
    if (_closed) return;
    _closed = true;
    _api._freeSession(_handle);
  }
}
