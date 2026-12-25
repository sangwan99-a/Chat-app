let wasmModule;
let loadPromise;

async function loadWasm() {
  if (!loadPromise) {
    loadPromise = (async () => {
      const module = await import('./pkg/chat_mls.js');
      await module.default();
      wasmModule = module;
      return module;
    })();
  }
  return loadPromise;
}

const bridge = {
  async initialize() {
    await loadWasm();
    return true;
  },
  createSession(identity) {
    if (!wasmModule) throw new Error('OpenMLS WebAssembly has not been initialized.');
    const session = new wasmModule.WasmMlsSession(identity);
    return {
      keyPackage: () => session.key_package(),
      createGroup: () => session.create_group(),
      addMember: (keyPackage) => session.add_member(keyPackage),
      pendingCommit: () => session.pending_commit(),
      mergePendingCommit: () => session.merge_pending_commit(),
      exportRatchetTree: () => session.export_ratchet_tree(),
      joinWelcome: (welcome, tree) => session.join_welcome(welcome, tree),
      encrypt: (plaintext) => session.encrypt(plaintext),
      decrypt: (ciphertext) => session.decrypt(ciphertext),
    };
  },
};

window.ChatMlsBridge = bridge;
export { bridge };
