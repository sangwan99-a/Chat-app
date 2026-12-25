use chat_mls::ffi::{
    chat_mls_buffer_free, chat_mls_buffer_pair_free, chat_mls_ciphersuite_id,
    chat_mls_session_add_member, chat_mls_session_create_group,
    chat_mls_session_decrypt, chat_mls_session_encrypt,
    chat_mls_session_export_ratchet_tree, chat_mls_session_free,
    chat_mls_session_join_welcome, chat_mls_session_key_package,
    chat_mls_session_merge_pending_commit, chat_mls_session_new,
    ChatMlsBuffer, ChatMlsBufferPair,
};

fn empty_buffer() -> ChatMlsBuffer {
    ChatMlsBuffer { ptr: core::ptr::null_mut(), len: 0, capacity: 0 }
}

#[test]
fn native_abi_two_sessions_exchange_an_authenticated_message() {
    let alice_id = b"ffi-test:alice";
    let bob_id = b"ffi-test:bob";
    // SAFETY: input slices remain alive for the duration of each call.
    let alice = unsafe { chat_mls_session_new(alice_id.as_ptr(), alice_id.len()) };
    let bob = unsafe { chat_mls_session_new(bob_id.as_ptr(), bob_id.len()) };
    assert!(!alice.is_null());
    assert!(!bob.is_null());
    assert_eq!(chat_mls_ciphersuite_id(), 0x0001);

    // SAFETY: each handle is exclusively used and all output structs are writable.
    unsafe {
        assert_eq!(chat_mls_session_create_group(alice), 0);
        let mut key_package = empty_buffer();
        assert_eq!(chat_mls_session_key_package(bob, &mut key_package), 0);

        let mut membership = ChatMlsBufferPair {
            first: empty_buffer(),
            second: empty_buffer(),
        };
        assert_eq!(
            chat_mls_session_add_member(alice, key_package.ptr, key_package.len, &mut membership),
            0,
        );
        chat_mls_buffer_free(&mut key_package);
        assert_eq!(chat_mls_session_merge_pending_commit(alice), 0);

        let mut tree = empty_buffer();
        assert_eq!(chat_mls_session_export_ratchet_tree(alice, &mut tree), 0);
        assert_eq!(
            chat_mls_session_join_welcome(
                bob,
                membership.first.ptr,
                membership.first.len,
                tree.ptr,
                tree.len,
            ),
            0,
        );

        let plaintext = b"native C ABI OpenMLS integration";
        let mut ciphertext = empty_buffer();
        assert_eq!(
            chat_mls_session_encrypt(alice, plaintext.as_ptr(), plaintext.len(), &mut ciphertext),
            0,
        );
        let mut recovered = empty_buffer();
        assert_eq!(
            chat_mls_session_decrypt(bob, ciphertext.ptr, ciphertext.len, &mut recovered),
            0,
        );
        assert_eq!(core::slice::from_raw_parts(recovered.ptr, recovered.len), plaintext);

        chat_mls_buffer_free(&mut tree);
        chat_mls_buffer_pair_free(&mut membership);
        chat_mls_buffer_free(&mut ciphertext);
        chat_mls_buffer_free(&mut recovered);
        chat_mls_session_free(alice);
        chat_mls_session_free(bob);
    }
}

#[test]
fn native_abi_rejects_invalid_identity_and_missing_group() {
    // SAFETY: null/empty input is explicitly rejected before dereferencing.
    assert!(unsafe { chat_mls_session_new(core::ptr::null(), 0) }.is_null());
    let id = b"ffi-test:no-group";
    // SAFETY: input slice remains alive for the call.
    let session = unsafe { chat_mls_session_new(id.as_ptr(), id.len()) };
    assert!(!session.is_null());
    // SAFETY: output is valid and the session is exclusively borrowed.
    unsafe {
        let mut out = empty_buffer();
        assert_eq!(chat_mls_session_export_ratchet_tree(session, &mut out), 4);
        chat_mls_session_free(session);
    }
}


#[test]
fn native_abi_rejects_oversized_lengths_before_dereferencing_input() {
    let one_byte = [b'x'];
    // SAFETY: the ABI must reject the oversized length before constructing a
    // slice, so the one-byte backing allocation is intentionally insufficient.
    let invalid = unsafe {
        chat_mls_session_new(one_byte.as_ptr(), 256)
    };
    assert!(invalid.is_null());
}


#[test]
fn native_abi_rejects_oversized_decrypt_input_before_dereferencing() {
    let id = b"ffi-test:decrypt-bounds";
    // SAFETY: input slice remains alive for the call.
    let session = unsafe { chat_mls_session_new(id.as_ptr(), id.len()) };
    assert!(!session.is_null());

    let one_byte = [b'x'];
    let mut output = empty_buffer();
    // SAFETY: the FFI must reject the declared size before constructing a
    // slice, so the one-byte allocation is intentionally insufficient.
    let status = unsafe {
        chat_mls_session_decrypt(
            session,
            one_byte.as_ptr(),
            chat_mls::MAX_APPLICATION_MESSAGE_BYTES + 1,
            &mut output,
        )
    };
    assert_eq!(status, 1);

    // SAFETY: session is a live handle and is freed exactly once.
    unsafe { chat_mls_session_free(session); }
}
