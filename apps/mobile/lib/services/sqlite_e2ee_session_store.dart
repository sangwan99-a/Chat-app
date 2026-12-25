import 'dart:typed_data';

import 'package:sqlite3/sqlite3.dart';

import 'e2ee_protocol.dart';
import 'e2ee_private_material_vault.dart';

const int maxEncryptedMlsStateBytes = 16 * 1024 * 1024;
const int maxProcessedMlsEnvelopeIdLength = 128;

/// Native-only encrypted SQLite prototype for the E2EE session-store contract.
///
/// The caller must obtain [databaseKey] from a platform-specific secret vault.
/// This class never generates, persists, logs, exports or transmits that key.
/// The SQLite3MultipleCiphers build hook is mandatory; opening fails closed
/// when the cipher extension is not present.
///
/// This prototype is not yet approved for production. Web requires a separate
/// encrypted WASM/storage implementation and key-custody review.
class SqliteE2eeSessionStore implements E2eeSessionStore {
  SqliteE2eeSessionStore._(this._database);

  final Database _database;
  bool _closed = false;


  /// Opens the encrypted store using a device-scoped key managed by the vault.
  /// The key is wiped from this method's mutable buffer after SQLite has
  /// accepted it; the vault remains the only durable owner of the key.
  static Future<SqliteE2eeSessionStore> openWithVault({
    required String path,
    required E2eePrivateMaterialVault vault,
    required String accountId,
    required String deviceId,
  }) async {
    final key = await vault.readOrCreateDatabaseKey(
      accountId: accountId,
      deviceId: deviceId,
    );
    try {
      return SqliteE2eeSessionStore.open(path: path, databaseKey: key);
    } finally {
      key.fillRange(0, key.length, 0);
    }
  }

  /// Opens an encrypted native database.
  ///
  /// [databaseKey] must be 32 bytes of cryptographically random key material
  /// retrieved from the platform's secure secret store. Do not use a password,
  /// username, app constant or key returned by the API.
  factory SqliteE2eeSessionStore.open({
    required String path,
    required Uint8List databaseKey,
  }) {
    if (path.isEmpty) {
      throw ArgumentError.value(path, 'path', 'Database path cannot be empty');
    }
    if (databaseKey.length != 32) {
      throw ArgumentError.value(
        databaseKey.length,
        'databaseKey',
        'A 32-byte random database key is required',
      );
    }

    final database = sqlite3.open(path);
    try {
      // Detect a plain SQLite build before touching or creating any tables.
      if (database.select('PRAGMA cipher;').isEmpty) {
        throw StateError(
          'Encrypted SQLite is unavailable. Refusing plaintext fallback.',
        );
      }

      final keyHex = databaseKey
          .map((byte) => byte.toRadixString(16).padLeft(2, '0'))
          .join();
      database.execute('PRAGMA key = "x\'$keyHex\'";');
      database.execute('PRAGMA busy_timeout = 5000;');

      // Force key validation before schema access. A wrong key on an existing
      // database must fail here rather than silently initialize a new schema.
      database.select('SELECT count(*) FROM sqlite_master;');

      database.execute('''
        CREATE TABLE IF NOT EXISTS e2ee_sessions (
          session_id TEXT PRIMARY KEY NOT NULL,
          revision INTEGER NOT NULL CHECK (revision >= 0),
          opaque_state BLOB NOT NULL CHECK (length(opaque_state) > 0)
        )
      ''');
      database.execute('''
        CREATE TABLE IF NOT EXISTS e2ee_processed_envelopes (
          session_id TEXT NOT NULL,
          envelope_id TEXT NOT NULL,
          PRIMARY KEY (session_id, envelope_id),
          FOREIGN KEY (session_id) REFERENCES e2ee_sessions(session_id)
            ON DELETE CASCADE
        ) WITHOUT ROWID
      ''');
      database.execute('PRAGMA foreign_keys = ON;');

      return SqliteE2eeSessionStore._(database);
    } catch (_) {
      database.close();
      rethrow;
    }
  }

  @override
  Future<E2eeSessionSnapshot?> read(String sessionId) async {
    _ensureOpen();
    _validateIdentifier(sessionId, 'sessionId');
    final rows = _database.select(
      'SELECT revision, opaque_state FROM e2ee_sessions WHERE session_id = ?',
      [sessionId],
    );
    if (rows.isEmpty) return null;
    final state = rows.first['opaque_state'] as Uint8List;
    if (state.isEmpty || state.length > maxEncryptedMlsStateBytes) {
      throw const FormatException('Stored MLS state is empty or exceeds 16 MiB.');
    }
    return E2eeSessionSnapshot(
      sessionId: sessionId,
      revision: rows.first['revision'] as int,
      opaqueState: Uint8List.fromList(state),
    );
  }

  @override
  Future<E2eeCommitResult> commit({
    required String sessionId,
    required int expectedRevision,
    required Uint8List nextOpaqueState,
    required String processedEnvelopeId,
  }) async {
    _ensureOpen();
    _validateIdentifier(sessionId, 'sessionId');
    _validateIdentifier(processedEnvelopeId, 'processedEnvelopeId');
    if (processedEnvelopeId.length > maxProcessedMlsEnvelopeIdLength) {
      throw ArgumentError.value(processedEnvelopeId.length, 'processedEnvelopeId', 'Must be at most 128 characters');
    }
    if (expectedRevision < 0 || expectedRevision >= 9_223_372_036_854_775_807) {
      throw ArgumentError.value(
        expectedRevision,
        'expectedRevision',
        'Must be non-negative and leave room for the next signed 64-bit revision',
      );
    }
    if (nextOpaqueState.isEmpty || nextOpaqueState.length > maxEncryptedMlsStateBytes) {
      throw ArgumentError.value(
        nextOpaqueState,
        'nextOpaqueState',
        'Session state must contain 1 byte to 16 MiB',
      );
    }

    _database.execute('BEGIN IMMEDIATE');
    var transactionOpen = true;
    try {
      final duplicate = _database.select(
        'SELECT 1 FROM e2ee_processed_envelopes '
        'WHERE session_id = ? AND envelope_id = ?',
        [sessionId, processedEnvelopeId],
      );
      if (duplicate.isNotEmpty) {
        _database.execute('ROLLBACK');
        transactionOpen = false;
        return E2eeCommitResult.alreadyProcessed;
      }

      final current = _database.select(
        'SELECT revision FROM e2ee_sessions WHERE session_id = ?',
        [sessionId],
      );
      final currentRevision =
          current.isEmpty ? 0 : current.first['revision'] as int;
      if (currentRevision != expectedRevision) {
        _database.execute('ROLLBACK');
        transactionOpen = false;
        return E2eeCommitResult.revisionConflict;
      }

      final nextRevision = currentRevision + 1;
      if (current.isEmpty) {
        _database.execute(
          'INSERT INTO e2ee_sessions(session_id, revision, opaque_state) '
          'VALUES (?, ?, ?)',
          [sessionId, nextRevision, Uint8List.fromList(nextOpaqueState)],
        );
      } else {
        _database.execute(
          'UPDATE e2ee_sessions SET revision = ?, opaque_state = ? '
          'WHERE session_id = ? AND revision = ?',
          [
            nextRevision,
            Uint8List.fromList(nextOpaqueState),
            sessionId,
            expectedRevision,
          ],
        );
      }

      _database.execute(
        'INSERT INTO e2ee_processed_envelopes(session_id, envelope_id) '
        'VALUES (?, ?)',
        [sessionId, processedEnvelopeId],
      );
      _database.execute('COMMIT');
      transactionOpen = false;
      return E2eeCommitResult.committed;
    } catch (_) {
      if (transactionOpen) {
        try {
          _database.execute('ROLLBACK');
        } catch (_) {
          // Preserve the original database error. The caller fails closed.
        }
      }
      rethrow;
    }
  }

  @override
  Future<bool> hasProcessedEnvelope({
    required String sessionId,
    required String envelopeId,
  }) async {
    _ensureOpen();
    _validateIdentifier(sessionId, 'sessionId');
    _validateIdentifier(envelopeId, 'envelopeId');
    if (envelopeId.length > maxProcessedMlsEnvelopeIdLength) {
      throw ArgumentError.value(envelopeId.length, 'envelopeId', 'Must be at most 128 characters');
    }
    return _database
        .select(
          'SELECT 1 FROM e2ee_processed_envelopes '
          'WHERE session_id = ? AND envelope_id = ?',
          [sessionId, envelopeId],
        )
        .isNotEmpty;
  }

  @override
  Future<void> delete(String sessionId) async {
    _ensureOpen();
    _validateIdentifier(sessionId, 'sessionId');
    _database.execute('BEGIN IMMEDIATE');
    var transactionOpen = true;
    try {
      _database.execute(
        'DELETE FROM e2ee_processed_envelopes WHERE session_id = ?',
        [sessionId],
      );
      _database.execute(
        'DELETE FROM e2ee_sessions WHERE session_id = ?',
        [sessionId],
      );
      _database.execute('COMMIT');
      transactionOpen = false;
    } catch (_) {
      if (transactionOpen) {
        try {
          _database.execute('ROLLBACK');
        } catch (_) {
          // Preserve the original database error.
        }
      }
      rethrow;
    }
  }

  Future<void> close() async {
    if (_closed) return;
    _database.close();
    _closed = true;
  }

  void _ensureOpen() {
    if (_closed) throw StateError('Session store is closed.');
  }

  void _validateIdentifier(String value, String name) {
    if (value.isEmpty ||
        value.length > 128 ||
        !RegExp(r'^[A-Za-z0-9_-]+$').hasMatch(value)) {
      throw ArgumentError.value(
        value,
        name,
        'Must be a safe 1–128 character identifier',
      );
    }
  }
}
