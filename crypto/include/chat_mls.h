#ifndef CHAT_MLS_H
#define CHAT_MLS_H
#include <stddef.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

typedef struct ChatMlsSession ChatMlsSession;
typedef struct { uint8_t *ptr; size_t len; size_t capacity; } ChatMlsBuffer;
typedef struct { ChatMlsBuffer first; ChatMlsBuffer second; } ChatMlsBufferPair;

enum ChatMlsStatus {
  CHAT_MLS_OK = 0,
  CHAT_MLS_INVALID_ARGUMENT = 1,
  CHAT_MLS_OPERATION_FAILED = 2,
  CHAT_MLS_PANIC = 3,
  CHAT_MLS_NO_GROUP = 4
};

uint32_t chat_mls_abi_version(void);
uint16_t chat_mls_ciphersuite_id(void);
ChatMlsSession *chat_mls_session_new(const uint8_t *identity, size_t identity_len);
void chat_mls_session_free(ChatMlsSession *session);
void chat_mls_buffer_free(ChatMlsBuffer *buffer);
void chat_mls_buffer_pair_free(ChatMlsBufferPair *pair);
int32_t chat_mls_session_key_package(ChatMlsSession *session, ChatMlsBuffer *out);
int32_t chat_mls_session_create_group(ChatMlsSession *session);
int32_t chat_mls_session_add_member(ChatMlsSession *session, const uint8_t *key_package, size_t key_package_len, ChatMlsBufferPair *out);
int32_t chat_mls_session_merge_pending_commit(ChatMlsSession *session);
int32_t chat_mls_session_join_welcome(ChatMlsSession *session, const uint8_t *welcome, size_t welcome_len, const uint8_t *ratchet_tree, size_t ratchet_tree_len);
int32_t chat_mls_session_export_ratchet_tree(ChatMlsSession *session, ChatMlsBuffer *out);
int32_t chat_mls_session_encrypt(ChatMlsSession *session, const uint8_t *plaintext, size_t plaintext_len, ChatMlsBuffer *out);
int32_t chat_mls_session_decrypt(ChatMlsSession *session, const uint8_t *ciphertext, size_t ciphertext_len, ChatMlsBuffer *out);

/* Calls on a session handle must be serialized. Input pointers must reference
 * readable allocations for the specified lengths and remain within the
 * per-operation limits (identity 255 B, KeyPackage 24 KiB, application/Welcome
 * 256 KiB, ratchet tree 16 MiB). Free each output with its matching function;
 * free functions clear the output struct. Never share handles across threads. */
#ifdef __cplusplus
}
#endif
#endif
