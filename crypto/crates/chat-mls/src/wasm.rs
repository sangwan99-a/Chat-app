//! WebAssembly API for browsers. Sessions are volatile and not durable.
use wasm_bindgen::prelude::*;
use openmls::prelude::MlsGroup;
use crate::engine::{MlsEngine, MembershipMessages};

#[wasm_bindgen]
pub struct WasmMlsSession {
    engine: MlsEngine,
    group: Option<MlsGroup>,
    pending: Option<MembershipMessages>,
}

#[wasm_bindgen]
impl WasmMlsSession {
    #[wasm_bindgen(constructor)]
    pub fn new(identity: &[u8]) -> Result<WasmMlsSession, JsError> {
        if identity.is_empty() || identity.len() > 255 {
            return Err(JsError::new("MLS identity must contain 1 to 255 bytes."));
        }
        let engine = MlsEngine::new(identity)
            .map_err(|_| JsError::new("OpenMLS identity creation failed."))?;
        Ok(Self { engine, group: None, pending: None })
    }
    pub fn key_package(&self) -> Result<Vec<u8>, JsError> {
        self.engine.create_key_package().map_err(|_| JsError::new("OpenMLS KeyPackage creation failed."))
    }
    pub fn create_group(&mut self) -> Result<(), JsError> {
        self.group = Some(self.engine.create_group().map_err(|_| JsError::new("OpenMLS group creation failed."))?);
        Ok(())
    }
    pub fn add_member(&mut self, key_package: &[u8]) -> Result<Vec<u8>, JsError> {
        let group = self.group.as_mut().ok_or_else(|| JsError::new("No active MLS group."))?;
        let messages = self.engine.add_member(group, key_package).map_err(|_| JsError::new("OpenMLS membership update failed."))?;
        let welcome = messages.welcome_tls.clone();
        self.pending = Some(messages);
        Ok(welcome)
    }
    pub fn pending_commit(&self) -> Result<Vec<u8>, JsError> {
        self.pending.as_ref().map(|m| m.commit_tls.clone()).ok_or_else(|| JsError::new("No pending MLS Commit."))
    }
    pub fn merge_pending_commit(&mut self) -> Result<(), JsError> {
        let group = self.group.as_mut().ok_or_else(|| JsError::new("No active MLS group."))?;
        self.engine.merge_pending_commit(group).map_err(|_| JsError::new("OpenMLS Commit merge failed."))?;
        self.pending = None;
        Ok(())
    }
    pub fn export_ratchet_tree(&self) -> Result<Vec<u8>, JsError> {
        let group = self.group.as_ref().ok_or_else(|| JsError::new("No active MLS group."))?;
        self.engine.export_ratchet_tree(group).map_err(|_| JsError::new("OpenMLS ratchet-tree export failed."))
    }
    pub fn join_welcome(&mut self, welcome: &[u8], ratchet_tree: &[u8]) -> Result<(), JsError> {
        self.group = Some(self.engine.join_from_welcome(welcome, ratchet_tree).map_err(|_| JsError::new("OpenMLS Welcome join failed."))?);
        Ok(())
    }
    pub fn encrypt(&mut self, plaintext: &[u8]) -> Result<Vec<u8>, JsError> {
        let group = self.group.as_mut().ok_or_else(|| JsError::new("No active MLS group."))?;
        self.engine.encrypt(group, plaintext).map_err(|_| JsError::new("OpenMLS encryption failed."))
    }
    pub fn decrypt(&mut self, ciphertext: &[u8]) -> Result<Vec<u8>, JsError> {
        let group = self.group.as_mut().ok_or_else(|| JsError::new("No active MLS group."))?;
        self.engine.decrypt(group, ciphertext).map_err(|_| JsError::new("OpenMLS decryption failed."))
    }
}
