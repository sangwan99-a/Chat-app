//! C ABI for native Flutter targets. Each session is single-threaded by contract.
//! Returned buffers are owned by Rust and must be freed with chat_mls_buffer_free.
use core::{mem, slice};
use zeroize::Zeroize;
use std::panic::{catch_unwind, AssertUnwindSafe};
use openmls::prelude::MlsGroup;
use crate::engine::{EngineError, MlsEngine, MembershipMessages};

#[repr(C)]
pub struct ChatMlsBuffer { pub ptr: *mut u8, pub len: usize, pub capacity: usize }
#[repr(C)]
pub struct ChatMlsBufferPair { pub first: ChatMlsBuffer, pub second: ChatMlsBuffer }
pub struct ChatMlsSession { engine: MlsEngine, group: Option<MlsGroup> }

const OK:i32=0; const INVALID:i32=1; const FAILED:i32=2; const PANIC:i32=3; const NO_GROUP:i32=4;
fn result_code(value: Result<(),EngineError>)->i32 { if value.is_ok(){OK}else{FAILED} }

unsafe fn input<'a>(ptr:*const u8,len:usize,max_len:usize)->Option<&'a [u8]> {
    if ptr.is_null() || len==0 || len>max_len || len>isize::MAX as usize { return None; }
    // SAFETY: caller guarantees a readable allocation of len bytes.
    Some(unsafe { slice::from_raw_parts(ptr,len) })
}
unsafe fn output(out:*mut ChatMlsBuffer,bytes:Vec<u8>)->bool {
    if out.is_null(){return false;}
    let mut bytes=bytes;
    let value=ChatMlsBuffer{ptr:bytes.as_mut_ptr(),len:bytes.len(),capacity:bytes.capacity()};
    mem::forget(bytes);
    // SAFETY: out is non-null and caller provides writable storage.
    unsafe { out.write(value); }
    true
}
unsafe fn output_pair(out:*mut ChatMlsBufferPair,m:MembershipMessages)->bool {
    if out.is_null(){return false;}
    let mut a=m.welcome_tls; let mut b=m.commit_tls;
    let pair=ChatMlsBufferPair{
        first:ChatMlsBuffer{ptr:a.as_mut_ptr(),len:a.len(),capacity:a.capacity()},
        second:ChatMlsBuffer{ptr:b.as_mut_ptr(),len:b.len(),capacity:b.capacity()},
    };
    mem::forget(a); mem::forget(b);
    // SAFETY: out is non-null and caller provides writable storage.
    unsafe { out.write(pair); }
    true
}

#[unsafe(no_mangle)] pub extern "C" fn chat_mls_abi_version()->u32{1}
#[unsafe(no_mangle)] pub extern "C" fn chat_mls_ciphersuite_id()->u16{crate::MLS_CIPHERSUITE_ID}

#[unsafe(no_mangle)]
pub unsafe extern "C" fn chat_mls_session_new(ptr:*const u8,len:usize)->*mut ChatMlsSession{
    catch_unwind(AssertUnwindSafe(||{
        // SAFETY: pointer validity is part of the C ABI contract.
        let Some(identity)=(unsafe{input(ptr,len,crate::identity::MAX_IDENTITY_BYTES)}) else{return core::ptr::null_mut()};
        match MlsEngine::new(identity){Ok(engine)=>Box::into_raw(Box::new(ChatMlsSession{engine,group:None})),Err(_)=>core::ptr::null_mut()}
    })).unwrap_or(core::ptr::null_mut())
}
#[unsafe(no_mangle)]
pub unsafe extern "C" fn chat_mls_session_free(session:*mut ChatMlsSession){
    if !session.is_null(){let _=catch_unwind(AssertUnwindSafe(||{
        // SAFETY: must be a live handle from session_new, freed exactly once.
        unsafe{drop(Box::from_raw(session));}
    }));}
}
unsafe fn free_buffer_value(buffer:ChatMlsBuffer){
    if !buffer.ptr.is_null(){
        // SAFETY: buffer must be an unmodified buffer returned by this library.
        let mut bytes = unsafe{Vec::from_raw_parts(buffer.ptr,buffer.len,buffer.capacity)};
        // Decrypted application plaintext and other sensitive output bytes must
        // not remain in the allocator after the caller releases the buffer.
        bytes.zeroize();
        drop(bytes);
    }
}
#[unsafe(no_mangle)]
pub unsafe extern "C" fn chat_mls_buffer_free(buffer:*mut ChatMlsBuffer){
    if buffer.is_null(){return;}
    let _=catch_unwind(AssertUnwindSafe(||{
        // SAFETY: pointer references the output struct supplied by this library.
        let value=unsafe{buffer.read()};
        // SAFETY: buffer is writable output storage; replace it with an empty value
        // before releasing the allocation so a repeated free is harmless.
        unsafe{buffer.write(ChatMlsBuffer{ptr:core::ptr::null_mut(),len:0,capacity:0});}
        // SAFETY: value is an owned buffer returned by this library.
        unsafe{free_buffer_value(value);}
    }));
}
#[unsafe(no_mangle)]
pub unsafe extern "C" fn chat_mls_buffer_pair_free(pair:*mut ChatMlsBufferPair){
    if pair.is_null(){return;}
    let _=catch_unwind(AssertUnwindSafe(||{
        // SAFETY: pointer references the output struct supplied by this library.
        let value=unsafe{pair.read()};
        // SAFETY: pair is writable output storage; clear it before releasing
        // allocations so a repeated free is harmless.
        unsafe{pair.write(ChatMlsBufferPair{first:ChatMlsBuffer{ptr:core::ptr::null_mut(),len:0,capacity:0},second:ChatMlsBuffer{ptr:core::ptr::null_mut(),len:0,capacity:0}});}
        // SAFETY: both values are owned buffers returned by this library.
        unsafe{free_buffer_value(value.first);free_buffer_value(value.second);}
    }));
}
#[unsafe(no_mangle)]
pub unsafe extern "C" fn chat_mls_session_key_package(s:*mut ChatMlsSession,out:*mut ChatMlsBuffer)->i32{
    if s.is_null()||out.is_null(){return INVALID;}
    catch_unwind(AssertUnwindSafe(||{
        // SAFETY: caller grants exclusive access to a live session handle.
        let s=unsafe{&mut *s};
        match s.engine.create_key_package(){Ok(b)=>if unsafe{output(out,b)}{OK}else{INVALID},Err(_)=>FAILED}
    })).unwrap_or(PANIC)
}
#[unsafe(no_mangle)]
pub unsafe extern "C" fn chat_mls_session_create_group(s:*mut ChatMlsSession)->i32{
    if s.is_null(){return INVALID;}
    catch_unwind(AssertUnwindSafe(||{
        // SAFETY: caller grants exclusive access to a live session handle.
        let s=unsafe{&mut *s};
        match s.engine.create_group(){Ok(g)=>{s.group=Some(g);OK},Err(_)=>FAILED}
    })).unwrap_or(PANIC)
}
#[unsafe(no_mangle)]
pub unsafe extern "C" fn chat_mls_session_add_member(s:*mut ChatMlsSession,kp:*const u8,n:usize,out:*mut ChatMlsBufferPair)->i32{
    if s.is_null()||out.is_null(){return INVALID;}
    catch_unwind(AssertUnwindSafe(||{
        // SAFETY: pointer validity and exclusive session access are caller obligations.
        let Some(kp)=(unsafe{input(kp,n,crate::identity::MAX_KEY_PACKAGE_BYTES)}) else{return INVALID};
        let s=unsafe{&mut *s}; let Some(g)=s.group.as_mut() else{return NO_GROUP};
        match s.engine.add_member(g,kp){Ok(m)=>if unsafe{output_pair(out,m)}{OK}else{INVALID},Err(_)=>FAILED}
    })).unwrap_or(PANIC)
}
#[unsafe(no_mangle)]
pub unsafe extern "C" fn chat_mls_session_merge_pending_commit(s:*mut ChatMlsSession)->i32{
    if s.is_null(){return INVALID;}
    catch_unwind(AssertUnwindSafe(||{
        // SAFETY: caller grants exclusive access to a live session handle.
        let s=unsafe{&mut *s}; let Some(g)=s.group.as_mut() else{return NO_GROUP};
        result_code(s.engine.merge_pending_commit(g))
    })).unwrap_or(PANIC)
}
#[unsafe(no_mangle)]
pub unsafe extern "C" fn chat_mls_session_join_welcome(s:*mut ChatMlsSession,w:*const u8,wn:usize,t:*const u8,tn:usize)->i32{
    if s.is_null(){return INVALID;}
    catch_unwind(AssertUnwindSafe(||{
        // SAFETY: input pointers and exclusive session access are caller obligations.
        let Some(w)=(unsafe{input(w,wn,crate::MAX_APPLICATION_MESSAGE_BYTES)}) else{return INVALID};
        let Some(t)=(unsafe{input(t,tn,crate::MAX_MLS_STATE_BYTES)}) else{return INVALID};
        let s=unsafe{&mut *s};
        match s.engine.join_from_welcome(w,t){Ok(g)=>{s.group=Some(g);OK},Err(_)=>FAILED}
    })).unwrap_or(PANIC)
}
#[unsafe(no_mangle)]
pub unsafe extern "C" fn chat_mls_session_encrypt(s:*mut ChatMlsSession,p:*const u8,n:usize,out:*mut ChatMlsBuffer)->i32{
    if s.is_null()||out.is_null(){return INVALID;}
    catch_unwind(AssertUnwindSafe(||{
        // SAFETY: input pointer and exclusive session access are caller obligations.
        let Some(p)=(unsafe{input(p,n,crate::MAX_APPLICATION_MESSAGE_BYTES)}) else{return INVALID};
        let s=unsafe{&mut *s};let Some(g)=s.group.as_mut() else{return NO_GROUP};
        match s.engine.encrypt(g,p){Ok(b)=>if unsafe{output(out,b)}{OK}else{INVALID},Err(_)=>FAILED}
    })).unwrap_or(PANIC)
}
#[unsafe(no_mangle)]
pub unsafe extern "C" fn chat_mls_session_decrypt(s:*mut ChatMlsSession,p:*const u8,n:usize,out:*mut ChatMlsBuffer)->i32{
    if s.is_null()||out.is_null(){return INVALID;}
    catch_unwind(AssertUnwindSafe(||{
        // SAFETY: input pointer and exclusive session access are caller obligations.
        let Some(p)=(unsafe{input(p,n,crate::MAX_APPLICATION_MESSAGE_BYTES)}) else{return INVALID};
        let s=unsafe{&mut *s};let Some(g)=s.group.as_mut() else{return NO_GROUP};
        match s.engine.decrypt(g,p){Ok(b)=>if unsafe{output(out,b)}{OK}else{INVALID},Err(_)=>FAILED}
    })).unwrap_or(PANIC)
}

#[unsafe(no_mangle)]
pub unsafe extern "C" fn chat_mls_session_export_ratchet_tree(s:*mut ChatMlsSession,out:*mut ChatMlsBuffer)->i32{
    if s.is_null()||out.is_null(){return INVALID;}
    catch_unwind(AssertUnwindSafe(||{
        // SAFETY: caller grants exclusive access to a live session handle.
        let s=unsafe{&mut *s};let Some(g)=s.group.as_ref() else{return NO_GROUP};
        match s.engine.export_ratchet_tree(g){Ok(b)=>if unsafe{output(out,b)}{OK}else{INVALID},Err(_)=>FAILED}
    })).unwrap_or(PANIC)
}
