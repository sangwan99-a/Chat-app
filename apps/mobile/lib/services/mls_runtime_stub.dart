import 'dart:typed_data';

class MlsBindings {
  static Future<MlsBindings> open() async =>
      throw UnsupportedError('OpenMLS runtime is not available on this target.');
  MlsSession createSession(Uint8List identity) =>
      throw UnsupportedError('OpenMLS runtime is not available on this target.');
}

class MlsSession {
  void createGroup() => throw UnsupportedError('OpenMLS runtime unavailable.');
  Uint8List keyPackage() => throw UnsupportedError('OpenMLS runtime unavailable.');
  ({Uint8List welcome, Uint8List commit}) addMember(Uint8List keyPackage) =>
      throw UnsupportedError('OpenMLS runtime unavailable.');
  void mergePendingCommit() => throw UnsupportedError('OpenMLS runtime unavailable.');
  Uint8List exportRatchetTree() => throw UnsupportedError('OpenMLS runtime unavailable.');
  void joinWelcome(Uint8List welcome, Uint8List ratchetTree) =>
      throw UnsupportedError('OpenMLS runtime unavailable.');
  Uint8List encrypt(Uint8List plaintext) => throw UnsupportedError('OpenMLS runtime unavailable.');
  Uint8List decrypt(Uint8List ciphertext) => throw UnsupportedError('OpenMLS runtime unavailable.');
  void close() {}
}
