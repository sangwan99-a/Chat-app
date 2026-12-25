export 'mls_runtime_stub.dart'
    if (dart.library.ffi) 'native_mls_bindings.dart'
    if (dart.library.js_interop) 'web_mls_bindings.dart';
